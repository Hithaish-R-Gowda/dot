import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';

const STORAGE = 'dotdesk-chats-v1';
const LAST_CHAT = 'dotdesk-active-chat-v1';
const FILE_ONLY_REQUEST = 'Analyze this attachment for a workplace IT issue.';
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const examples = ['Payroll won’t open', 'How do I connect to VPN?', 'How do I reset my password?'];
const moodLabels = {
  listening: 'Ready to help',
  checking: 'Checking your request',
  responding: 'Answer ready',
  troubleshooting: 'Troubleshooting steps ready',
  attachment: 'Attachment reviewed',
  redirect: 'Workplace IT support only',
  healthy: 'Service responding',
  failed: 'Something went wrong',
  question: 'More detail needed',
  concerned: 'Outage detected',
  matched: 'Existing incident found',
  tracked: 'Ticket activity available',
  resolved: 'Recovery verified',
};

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

async function api(path, body) {
  const response = await fetch('/api' + path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

function encodeAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: reader.result.split(',')[1] });
    reader.onerror = () => reject(new Error('Could not read the attached file.'));
    reader.readAsDataURL(file);
  });
}

function Icon({ name }) {
  const paths = {
    logo: <><circle cx="7" cy="7" r="1.5" /><circle cx="17" cy="7" r="1.5" /><circle cx="7" cy="17" r="1.5" /><circle cx="17" cy="17" r="1.5" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    history: <><path d="M4 12a8 8 0 1 1 2 5.3M4 7v5h5" /><path d="M12 8v4l3 2" /></>,
    chat: <path d="M5 5h14v11H9l-4 3V5Z" />,
    sidebar: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M10 5v14" /></>,
    clip: <path d="m17 8-7.2 7.2a1.5 1.5 0 0 0 2.1 2.1l8-8a3.5 3.5 0 0 0-5-5l-8.8 8.8a5.5 5.5 0 0 0 7.8 7.8l5.8-5.8" />,
    bolt: <path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z" />,
  };
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Health({ health }) {
  return <span className={'status-pill ' + (health === 200 ? 'status-good' : health === 503 ? 'status-down' : '')}>
    <span className="status-dot" aria-hidden="true" />
    {health === 200 ? 'HTTP 200 · Healthy' : health === 503 ? 'HTTP 503 · Unavailable' : 'Health unknown'}
  </span>;
}

function Ticket({ ticket, busy, approve }) {
  if (!ticket) return <p>Ticket details are loading or unavailable.</p>;
  const resolvable = ticket.status === 'Awaiting approval' || ticket.status === 'Escalated';
  return <article className="ticket-card">
    <div className="ticket-meta">
      <strong>#{ticket.id} · {ticket.service}</strong>
      <span className={'status-pill ' + (ticket.status === 'Resolved' ? 'status-good' : resolvable ? 'status-down' : '')}>{ticket.status}</span>
    </div>
    <h3>{ticket.description}</h3>
    <ol className="timeline" aria-label="Incident activity">
      {ticket.events.map((event, index) => <li key={index}>{event}</li>)}
    </ol>
    {resolvable && <button className="primary-button" type="button" disabled={busy} onClick={() => approve(ticket.id)}>
      {ticket.status === 'Escalated' ? 'Approve recovery retry' : 'Approve & run recovery'}
    </button>}
  </article>;
}

const FAILURE_REPORT = /\b(?:errors?|fail(?:s|ed|ing)?|broken|crash(?:es|ed|ing)?|offline|down|stuck|locked|forgot|timeout|timed out|(?:can|won|doesn|isn)['\u2019]t)\b/i;

function getMood(message, tickets) {
  if (!message) return 'listening';
  const ticket = tickets.find(item => item.id === message.ticketId);
  if (ticket?.status === 'Resolved') return 'resolved';
  if (ticket?.status === 'Escalated') return 'concerned';
  const result = message.result;
  if (result?.question) return 'question';
  if (result?.activeTicket) return 'matched';
  if (result?.health === 503) return 'concerned';
  if (result?.health === 200) return 'healthy';
  if (result?.title === 'Workplace IT support') return 'redirect';
  if (result?.source === 'Attachment') return 'attachment';
  if (result?.answer) return FAILURE_REPORT.test(message.description ?? '') ? 'troubleshooting' : 'responding';
  if (ticket) return 'tracked';
  return 'listening';
}

export default function App() {
  const [chats, setChats] = useState(() => load(STORAGE, []));
  const [active, setActive] = useState(() => load(LAST_CHAT, null));
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState('');
  const [tickets, setTickets] = useState([]);
  const [health, setHealth] = useState(null);
  const [activity, setActivity] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [storageError, setStorageError] = useState(false);
  const composer = useRef(null);
  const fileInput = useRef(null);
  const scrollArea = useRef(null);
  const chat = chats.find(item => item.id === active);
  const messages = chat?.messages ?? [];
  const lastMessage = messages.at(-1);
  const mood = busy ? 'checking' : error ? 'failed' : getMood(lastMessage, tickets);
  const busyRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(chats));
      localStorage.setItem(LAST_CHAT, JSON.stringify(active));
      setStorageError(false);
    } catch { setStorageError(true); }
  }, [chats, active]);

  useEffect(() => {
    let stopped = false;
    async function refresh() {
      try {
        const state = await api('/state');
        if (!stopped && !busyRef.current) {
          setTickets(state.tickets);
          setHealth(state.health);
        }
      } catch { /* Explicit actions report connection errors. */ }
    }
    refresh();
    const timer = setInterval(refresh, 4000);
    return () => { stopped = true; clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = scrollArea.current.scrollHeight;
  }, [active, messages.length, busy, notice, error]);

  function open(id) {
    setActive(id);
    setActivity(false);
    setSidebar(false);
    setDraft('');
    setAttachment('');
    if (fileInput.current) fileInput.current.value = '';
    setError('');
    setNotice('');
  }

  function append(id, ...next) {
    setChats(all => {
      const previous = all.find(item => item.id === id);
      const updated = {
        id,
        title: previous?.title ?? (next.find(item => item.role === 'user')?.text || 'New chat').slice(0, 72),
        messages: [...(previous?.messages ?? []), ...next],
      };
      return [updated, ...all.filter(item => item.id !== id)];
    });
  }

  function editMessage(chatId, messageId, data) {
    setChats(all => all.map(item => item.id !== chatId ? item : {
      ...item, messages: item.messages.map(message => message.id === messageId ? { ...message, ...data } : message),
    }));
  }

  async function action(name, handle) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(name);
    setError('');
    try { await handle(); }
    catch (failure) { setError(failure.message || 'Something went wrong. Try again.'); }
    finally { busyRef.current = false; setBusy(''); }
  }

  function ask(text = draft, service, parentMessage) {
    const file = parentMessage ? null : attachment;
    const description = text.trim() || (file ? FILE_ONLY_REQUEST : '');
    if (!description || busyRef.current) return;
    const id = chat?.id ?? crypto.randomUUID();
    const filename = parentMessage?.attachment ?? file?.name;
    const history = messages
      .filter(message => message.role === 'user' || message.result?.answer)
      .slice(-8)
      .map(message => ({ role: message.role, text: (message.text ?? message.result.answer).slice(0, 1000) }));
    action('ask', async () => {
      setActive(id);
      setDraft('');
      setAttachment('');
      setNotice('');
      if (fileInput.current) fileInput.current.value = '';
      append(id, { id: crypto.randomUUID(), role: 'user', text: service || description, attachment: service ? undefined : filename });
      try {
        const payload = file ? await encodeAttachment(file) : undefined;
        const result = await api('/check', { description, service, history, attachment: payload });
        if (typeof result.health === 'number') setHealth(result.health);
        if (parentMessage) editMessage(id, parentMessage.id, { done: true });
        append(id, { id: crypto.randomUUID(), role: 'assistant', result, description, attachment: filename });
      } catch (failure) {
        if (!service) { setDraft(text); setAttachment(file); }
        throw failure;
      }
    });
  }

  function addTicket(ticket) {
    setTickets(current => [ticket, ...current.filter(item => item.id !== ticket.id)].sort((a, b) => b.id - a.id));
  }

  function submit(message) {
    const finding = message.result;
    action('ticket', async () => {
      const linked = finding.activeTicket?.id;
      const alreadyFollowing = linked && messages.some(entry => entry.ticketId === linked);
      const ticket = linked
        ? alreadyFollowing ? tickets.find(item => item.id === linked) ?? finding.activeTicket : await api('/tickets/' + linked + '/follow', {})
        : await api('/tickets', { description: message.description, service: finding.service, attachment: message.attachment || undefined });
      addTicket(ticket);
      editMessage(active, message.id, { done: true, ticketId: ticket.id });
      append(active, { id: crypto.randomUUID(), role: 'assistant', ticketId: ticket.id, text: linked ? 'You’re following this incident.' : 'I opened this ticket and will show its activity here.' });
    });
  }

  function approve(id) {
    action('approve', async () => {
      const ticket = await api('/tickets/' + id + '/approve', {});
      addTicket(ticket);
      if (typeof ticket.health === 'number') setHealth(ticket.health);
      if (ticket.status === 'Resolved') {
        setNotice('Payroll is back online. Recovery verified.');
      } else {
        setNotice('Recovery needs review. See the incident activity.');
      }
    });
  }

  function triggerOutage() {
    action('outage', async () => {
      const state = await api('/demo/outage', {});
      setHealth(state.health);
      setActivity(false);
      setNotice('Demo outage started. Tell Dotdesk that Payroll won’t open.');
    });
  }

  function renderMessage(message) {
    const result = message.result;
    const currentTicket = tickets.find(ticket => ticket.id === message.ticketId);
    const isUser = message.role === 'user';
    return <li key={message.id} className="message" data-role={message.role}>
      <div className="message-label">{isUser ? 'You' : 'Dotdesk'}</div>
      <div className="message-body">
        {message.text && <p className="message-text">{message.text}</p>}
        {isUser && message.attachment && <p className="message-source">Attachment · {message.attachment}</p>}
        {result?.answer && <>
          <h3>{result.title}</h3>
          <p className="message-text">{result.answer}</p>
          <p className="message-source">Source · {result.source}</p>
        </>}
        {result?.question && <>
          <p className="message-text">{result.question}</p>
          {!message.done && <div className="action-row"><button className="secondary-button" type="button" disabled={Boolean(busy)} onClick={() => ask(message.description, 'Payroll', message)}>Payroll</button></div>}
        </>}
        {result?.service && <>
          <h3>{result.activeTicket ? 'Existing incident #' + result.activeTicket.id : 'Review ticket draft'}</h3>
          <div className="action-row"><strong>{result.service}</strong><Health health={result.health} /></div>
          <p className="message-text">{result.activeTicket ? 'This issue already has an incident. Follow it to get the same recovery updates.' : message.description}</p>
          {result.runbook && <p className="message-source">Runbook · {result.runbook} · Approval required</p>}
          {!message.done && <div className="action-row"><button className="primary-button" type="button" disabled={Boolean(busy)} onClick={() => submit(message)}>{result.activeTicket ? 'Follow incident' : 'Submit ticket'}</button></div>}
        </>}
        {result?.analysis && <div className="attachment-analysis">
          <h3>File findings</h3>
          <p className="message-text">{result.analysis}</p>
        </div>}
        {message.ticketId && !result && <Ticket ticket={currentTicket} busy={Boolean(busy)} approve={approve} />}
      </div>
    </li>;
  }

  return <div className="chat-shell" data-sidebar-open={sidebar}>
    {sidebar && <button className="mobile-scrim" aria-label="Close sidebar" onClick={() => setSidebar(false)} />}
    <aside className="chat-sidebar" id="chat-history" aria-label="Conversation history">
      <div className="sidebar-brand"><span className="brand-icon"><Icon name="logo" /></span> Dotdesk</div>
      <nav className="sidebar-nav" aria-label="Workspace">
        <button className="new-chat-button" type="button" disabled={Boolean(busy)} onClick={() => { open(null); composer.current?.focus(); }}><Icon name="plus" /> New chat</button>
        <button type="button" aria-current={activity ? 'page' : undefined} disabled={Boolean(busy)} onClick={() => { setActivity(true); setSidebar(false); setNotice(''); setError(''); }}><Icon name="history" /> Fix history</button>
      </nav>
      <h2 className="history-title">Chats</h2>
      <ul className="history-list">
        {chats.map(item => <li key={item.id}>
          <button className="history-button" type="button" aria-current={!activity && item.id === active ? 'page' : undefined} disabled={Boolean(busy)} title={item.title} onClick={() => open(item.id)}><Icon name="chat" /><span>{item.title}</span></button>
        </li>)}
        {!chats.length && <li className="history-empty">Your chats appear here.</li>}
      </ul>
      <div className="sidebar-foot"><span>Payroll demo</span><Health health={health} /></div>
    </aside>

    <main className="chat-main">
      <header className="chat-header">
        <button className="sidebar-toggle" type="button" aria-controls="chat-history" aria-expanded={sidebar} aria-label="Toggle chat history" onClick={() => setSidebar(value => !value)}><Icon name="sidebar" /></button>
        <h1 className="chat-header-title">{activity ? 'Fix history' : chat?.title || 'New chat'}</h1>
        <div className="header-actions">
          <button className="demo-button" type="button" disabled={Boolean(busy) || health === 503} onClick={triggerOutage}><Icon name="bolt" /><span>{health === 503 ? 'Demo outage active' : 'Trigger demo outage'}</span></button>
        </div>
      </header>

      <div className="chat-scroll" ref={scrollArea}>
        <div className="chat-content">
          {!activity && <div className="chat-avatar">
            <div className="avatar-stage"><Avatar state={mood === 'tracked' ? 'matched' : mood} /></div>
            <div className="avatar-caption" role="status">{moodLabels[mood]}</div>
          </div>}
          {!activity && !messages.length && <div className="empty-chat">
            <h2>How can I help?</h2>
            <p>Ask an IT question or describe an issue. I can check Payroll and help you raise a ticket.</p>
            <div className="starters">
              {examples.map(text => <button key={text} className="secondary-button" type="button" disabled={Boolean(busy)} onClick={() => ask(text)}>{text}</button>)}
            </div>
          </div>}
          {!activity && messages.length > 0 && <ol className="message-list" aria-label="Conversation">{messages.map(renderMessage)}</ol>}
          {activity && <div className="activity-list">
            <h2>Ticket activity</h2>
            <p>Runbook decisions, approvals and verified recovery results.</p>
            {!tickets.length && <p>No tickets yet. Start a chat and report a Payroll issue to create one.</p>}
            {tickets.map(ticket => <Ticket key={ticket.id} ticket={ticket} busy={Boolean(busy)} approve={approve} />)}
          </div>}
          {busy === 'ask' && <p className="notice-message" role="status">Checking your request…</p>}
          {busy === 'approve' && <p className="notice-message" role="status">Checking recovery…</p>}
          {notice && <p className="notice-message" role="status">{notice}</p>}
          {error && <p className="error-message" role="alert">{error}</p>}
          {storageError && <p className="error-message" role="alert">This browser could not save your chats.</p>}
        </div>
      </div>

      {!activity && <div className="chat-composer">
        <form className="composer-form" onSubmit={event => { event.preventDefault(); ask(); }}>
          <textarea ref={composer} aria-label="Ask Dotdesk" placeholder="Ask a question or report an IT issue…" value={draft} maxLength={600} rows={2}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                ask();
              }
            }} />
          <div className="composer-toolbar">
            <input ref={fileInput} type="file" accept=".txt,.log,.csv,.json,.md,.pdf,.png,.jpg,.jpeg,.webp" hidden onChange={event => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (file.size === 0 || file.size > MAX_FILE_BYTES) {
                setError('Choose a non-empty file under 3 MB.');
                event.target.value = '';
                return;
              }
              setError('');
              setAttachment(file);
            }} />
            <button className="secondary-button" type="button" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()}><Icon name="clip" /> Attach file</button>
            {attachment && <button className="attachment-name" type="button" title="Remove attachment" onClick={() => { setAttachment(''); fileInput.current.value = ''; }}>{attachment.name} ×</button>}
            <button className="primary-button" type="submit" disabled={Boolean(busy) || (!draft.trim() && !attachment)}>Send</button>
          </div>
        </form>
      </div>}
    </main>
  </div>;
}
