import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { createServer, get } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { askGemini, findRunbookAnswer, isWorkQuestion, scopeRedirect } from './runbook/index.mjs';
import { decodeAttachment, maxAttachmentBytes, summarizeAttachment } from './runbook/attachments.mjs';

const SERVICE = 'Payroll';
const RUNBOOK = 'Restart Payroll worker';
const LOOPBACK = '127.0.0.1';
const DIST = fileURLToPath(new URL('./dist', import.meta.url));
const DEFAULT_TICKET_FILE = fileURLToPath(new URL('./.data/tickets.json', import.meta.url));
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function listen(server, port) {
  server.listen(port, LOOPBACK);
  return once(server, 'listening');
}

async function createPayrollService() {
  let worker = null;
  const service = createServer((req, res) => {
    if (req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(worker ? 200 : 503).end(worker ? 'Payroll is healthy' : 'Payroll worker is offline');
  });

  async function startWorker() {
    if (worker) return;
    // Keep the demo worker alive until the fixed recovery action terminates it.
    const next = new Worker('setInterval(() => {}, 60_000)', { eval: true });
    next.on('exit', () => {
      if (worker === next) worker = null;
    });
    await once(next, 'online');
    worker = next;
  }

  async function stopWorker() {
    if (worker) await worker.terminate();
  }

  await listen(service, 0);
  try {
    await startWorker();
  } catch (error) {
    service.close();
    throw error;
  }
  const healthUrl = new URL('/health', `http://${LOOPBACK}:${service.address().port}`);

  return {
    startWorker,
    stopWorker,
    probe() {
      return new Promise((resolveProbe, reject) => {
        const request = get(healthUrl, (response) => {
          response.resume();
          response.on('end', () => resolveProbe(response.statusCode));
          response.on('error', reject);
        });
        request.setTimeout(2_000, () => request.destroy(new Error('Payroll health check timed out')));
        request.on('error', reject);
      });
    },
    async close() {
      service.close();
      await stopWorker();
    },
  };
}

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  }).end(JSON.stringify(body));
}

async function readBody(req, limit = 24_000) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) throw new HttpError(413, 'This report is too large. Choose a file under 3 MB.');
  if (!size) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected object');
    return value;
  } catch {
    throw new HttpError(400, 'Expected a JSON object.');
  }
}

function getDescription(body) {
  if (typeof body.description !== 'string' || !body.description.trim() || body.description.length > 2_000) {
    throw new HttpError(400, 'Describe the issue in 1–2,000 characters.');
  }
  return body.description.trim();
}

function attachmentName(value) {
  const name = typeof value === 'string' ? value : value?.name;
  return typeof name === 'string' ? name.trim().slice(0, 180) : '';
}

async function serveStatic(res, pathname) {
  const name = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const asset = resolve(DIST, '.' + name);
  if (!asset.startsWith(DIST + sep)) throw new HttpError(404, 'Page not found.');
  try {
    const bytes = await readFile(asset);
    res.writeHead(200, { 'content-type': TYPES[extname(asset)] || 'application/octet-stream' }).end(bytes);
  } catch (error) {
    if (['ENOENT', 'EISDIR'].includes(error.code)) throw new HttpError(404, 'Page not found.');
    throw error;
  }
}

async function readTickets(ticketFile) {
  if (!ticketFile) return new Map();
  let rows;
  try {
    rows = JSON.parse(await readFile(ticketFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw error;
  }
  if (!Array.isArray(rows) || rows.some(ticket => !Number.isSafeInteger(ticket?.id) || !Array.isArray(ticket.events))) {
    throw new Error('Invalid ticket history file.');
  }
  return new Map(rows.sort((a, b) => a.id - b.id).map(ticket => [ticket.id, ticket]));
}

async function writeTickets(ticketFile, tickets) {
  await mkdir(dirname(ticketFile), { recursive: true });
  const temporaryFile = `${ticketFile}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryFile, JSON.stringify([...tickets.values()], null, 2), { mode: 0o600, flag: 'wx', flush: true });
    await rename(temporaryFile, ticketFile);
  } catch (error) {
    await unlink(temporaryFile).catch(() => {});
    throw error;
  }
}

export async function createAppServer({ ticketFile } = {}) {
  const tickets = await readTickets(ticketFile);
  const payroll = await createPayrollService();
  let nextId = Math.max(103, [...tickets.keys()].at(-1) ?? 103) + 1;
  let queue = Promise.resolve();

  async function saveTicket(ticket) {
    if (ticketFile) await writeTickets(ticketFile, new Map(tickets).set(ticket.id, ticket));
    tickets.set(ticket.id, ticket);
    return ticket;
  }

  function activeIncident() {
    return [...tickets.values()].find((ticket) => ticket.status === 'Awaiting approval' || ticket.status === 'Escalated');
  }

  function addFollower(ticket) {
    return saveTicket({
      ...ticket,
      followers: ticket.followers + 1,
      events: [...ticket.events, 'Another report was linked to this incident.'],
    });
  }

  async function route(method, pathname, body) {
    if (method === 'GET' && pathname === '/api/state') {
      return { tickets: [...tickets.values()].reverse(), health: await payroll.probe() };
    }
    if (method === 'POST' && pathname === '/api/demo/outage') {
      await payroll.stopWorker();
      return { health: await payroll.probe() };
    }
    if (method === 'POST' && pathname === '/api/check') {
      const description = getDescription(body);
      let file;
      if (body.attachment) {
        try { file = decodeAttachment(body.attachment); }
        catch (error) { throw new HttpError(400, error.message); }
      }
      const payrollIssue = body.service === SERVICE ||
        /\b(payroll|payslips?|pay stubs?|salar(?:y|ies))\b/i.test(description);
      const fileOnly = file && description === 'Analyze this attachment for a workplace IT issue.';
      if (body.service !== SERVICE && !fileOnly && !isWorkQuestion(description, file?.text)) {
        return { answer: scopeRedirect, source: 'Runbook', title: 'Workplace IT support' };
      }
      let analysis = file?.text ? summarizeAttachment(file) : undefined;
      if (file?.inlineData) {
        try {
          analysis = await askGemini(description, [], file);
          analysis = analysis ? 'Gemini file analysis\n' + analysis :
            'PDF and image analysis requires a configured Gemini API key or a readable file.';
        } catch {
          analysis = 'Gemini could not analyze the file. Try again or attach the relevant text as a log.';
        }
      }
      const localAnswer = body.service !== SERVICE &&
        (findRunbookAnswer(description) || (!payrollIssue && file?.text && findRunbookAnswer(file.text)));
      if (localAnswer) {
        return { answer: localAnswer.answer, source: 'Runbook', title: localAnswer.title, analysis };
      }
      if (!payrollIssue) {
        if (file?.inlineData) return { answer: analysis, source: 'Attachment', title: file.name };
        try {
          const answer = await askGemini(description, body.history, file);
          if (answer) return { answer, source: 'Gemini', title: 'Troubleshooting guidance', analysis };
        } catch {
          if (analysis) return { answer: analysis, source: 'Attachment', title: 'Local file findings' };
          return { question: 'Gemini is unavailable. Which app or device is affected?' };
        }
        if (analysis) return { answer: analysis, source: 'Attachment', title: 'Local file findings' };
        return { question: 'I found no matching runbook. Which app or device is affected?' };
      }
      const health = await payroll.probe();
      return { service: SERVICE, health, activeTicket: health === 503 ? activeIncident() : undefined,
        runbook: health === 503 ? RUNBOOK : undefined, analysis };
    }
    if (method === 'POST' && pathname === '/api/tickets') {
      const description = getDescription(body);
      if (body.service !== SERVICE) throw new HttpError(400, 'Choose Payroll to continue.');
      const health = await payroll.probe();
      const active = health === 503 ? activeIncident() : undefined;
      if (active) return addFollower(active);
      const attachment = attachmentName(body.attachment);
      const ticket = {
        id: nextId,
        description,
        service: SERVICE,
        status: health === 503 ? 'Awaiting approval' : 'Open',
        followers: 1,
        health,
        events: [`Ticket opened. Payroll health check returned HTTP ${health}.`],
      };
      if (attachment) {
        ticket.attachment = attachment;
        ticket.events.push(`Attachment referenced: ${attachment}.`);
      }
      if (health === 503) {
        ticket.runbook = RUNBOOK;
        ticket.events.push(`Recommended runbook: ${RUNBOOK}. Human approval required.`);
      }
      await saveTicket(ticket);
      nextId += 1;
      return ticket;
    }
    const action = pathname.match(/^\/api\/tickets\/(\d+)\/(follow|approve)$/);
    if (method !== 'POST' || !action) throw new HttpError(404, 'Page not found.');
    const existing = tickets.get(Number(action[1]));
    if (!existing) throw new HttpError(404, 'This ticket was not found.');
    const ticket = { ...existing, events: [...existing.events] };
    if (action[2] === 'follow') return addFollower(ticket);
    if (ticket.status === 'Resolved') return ticket;
    if (ticket.status !== 'Awaiting approval' && ticket.status !== 'Escalated') {
      throw new HttpError(409, 'This ticket has no recovery to approve.');
    }
    ticket.events.push('Operator approved the Payroll worker recovery.');
    try {
      const before = await payroll.probe();
      if (before === 503) {
        await payroll.startWorker();
        ticket.events.push('The Payroll worker was restarted.');
      }
      const after = await payroll.probe();
      ticket.health = after;
      ticket.events.push(`Payroll health was HTTP ${before} before recovery and HTTP ${after} afterward.`);
      if (after !== 200) throw new Error(`Unexpected health status: ${after}`);
      ticket.status = 'Resolved';
      ticket.events.push(before === 200
        ? 'Payroll was already healthy. Incident resolved after verification.'
        : 'Payroll recovery verified. Incident resolved.');
    } catch {
      ticket.status = 'Escalated';
      ticket.events.push('The agent could not verify recovery. An operator needs to investigate.');
    }
    return saveTicket(ticket);
  }

  const app = createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, `http://${LOOPBACK}`);
      if (!pathname.startsWith('/api/')) {
        if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed.');
        await serveStatic(res, pathname);
        return;
      }
      const limit = pathname === '/api/check' ? Math.ceil(maxAttachmentBytes * 4 / 3) + 24_000 : undefined;
      const body = req.method === 'POST' ? await readBody(req, limit) : {};
      // An external advice request must not block ticket updates or recovery.
      if (req.method === 'POST' && pathname === '/api/check') {
        json(res, 200, await route(req.method, pathname, body));
        return;
      }
      // Serialize changes so simultaneous reports share an incident.
      const operation = queue.then(async () => json(res, 200, await route(req.method, pathname, body)));
      queue = operation.catch(() => {});
      await operation;
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      json(res, error.status || 500, { error: error.status ? error.message : 'The request could not be completed.' });
    }
  });
  app.once('close', () => void payroll.close());
  return app;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createAppServer({ ticketFile: process.env.DOTDESK_TICKET_FILE || DEFAULT_TICKET_FILE });
  try {
    await listen(app, Number(process.env.PORT || 4317));
    console.log(`DotDesk listening on http://${LOOPBACK}:${app.address().port}`);
  } catch (error) {
    app.close();
    throw error;
  }
}
