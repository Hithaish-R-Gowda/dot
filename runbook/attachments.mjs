export const maxAttachmentBytes = 3 * 1024 * 1024;

const formats = {
  txt: 'text/plain', log: 'text/plain', csv: 'text/plain', json: 'text/plain', md: 'text/plain',
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
};

export function decodeAttachment(value) {
  if (!value || typeof value.name !== 'string' || typeof value.data !== 'string') {
    throw new Error('Choose a supported file before sending.');
  }
  const name = value.name.split(/[\\/]/).at(-1).slice(0, 180);
  const mimeType = formats[name.split('.').at(-1).toLowerCase()];
  if (!mimeType || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.data)) {
    throw new Error('Use a TXT, LOG, CSV, JSON, Markdown, PDF, PNG, JPEG or WebP file.');
  }
  const bytes = Buffer.from(value.data, 'base64');
  if (bytes.length === 0 || bytes.length > maxAttachmentBytes || bytes.toString('base64') !== value.data) {
    throw new Error('Choose a valid file under 3 MB.');
  }
  if (mimeType === 'text/plain') {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new Error('This text file must use UTF-8 encoding.'); }
    if (text.includes('\0')) throw new Error('The selected file is not plain text.');
    return { name, text };
  }
  const valid = {
    'application/pdf': () => bytes.subarray(0, 5).toString() === '%PDF-',
    'image/png': () => bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    'image/jpeg': () => bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
    'image/webp': () => bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP',
  };
  if (!valid[mimeType]()) throw new Error('The file contents do not match its extension.');
  return { name, inlineData: { mimeType, data: value.data } };
}

export function summarizeAttachment(attachment) {
  const lines = attachment.text.split(/\r?\n/);
  const signals = lines.filter(line => /\b(error|failed|failure|exception|timeout|denied|unavailable|warn(?:ing)?|[45]\d\d)\b/i.test(line));
  const examples = signals.slice(0, 4).map(line => line.trim().slice(0, 220));
  return [
    `${attachment.name} · ${lines.length} lines · ${signals.length} lines with error or warning indicators.`,
    ...examples,
    ...(examples.length ? [] : ['No common error indicators found. Share the affected app and what you expected to happen.']),
  ].join('\n');
}
