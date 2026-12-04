import { readFileSync } from 'node:fs';

const rules = JSON.parse(readFileSync(new URL('./rules.json', import.meta.url), 'utf8'));
const entries = rules.entries.map(entry => ({ ...entry, match: new RegExp(entry.pattern, 'i') }));
const supported = new RegExp(rules.scope.supported, 'i');
const excluded = new RegExp(rules.scope.excluded, 'i');

export const scopeRedirect = rules.scope.redirect;
export function isWorkQuestion(question, fileText = '') {
  return !excluded.test(question) && (supported.test(question) || supported.test(fileText));
}
export function findRunbookAnswer(question) {
  const matches = entries.filter(entry => entry.match.test(question))
  return matches.length === 1 ? matches[0] : undefined
}

function recentTurns(history) {
  if (!Array.isArray(history)) return []

  const turns = []
  let pendingUser
  for (const message of history.slice(-8)) {
    if (typeof message?.text !== 'string') continue
    const text = message.text.trim().slice(0, 800)
    if (!text) continue

    if (message.role === 'user') {
      pendingUser = { role: 'user', parts: [{ text }] }
    } else if (message.role === 'assistant' && pendingUser) {
      turns.push(pendingUser, { role: 'model', parts: [{ text }] })
      pendingUser = undefined
    }
  }
  return turns
}

export async function askGemini(question, history, attachment) {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) return undefined
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite'
  const parts = [{ text: question }];
  if (attachment?.text) parts.push({ text: 'Attached file evidence:\n' + attachment.text.slice(0, 18_000) });
  if (attachment?.inlineData) parts.push({ inlineData: attachment.inlineData });
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: rules.guidance }] },
        contents: [...recentTurns(history), { role: 'user', parts }],
      }),
    },
  )
  if (!response.ok) throw new Error('Gemini request failed')
  const result = await response.json()
  return result.candidates?.[0]?.content?.parts?.filter(part => !part.thought)
    .map(part => part.text ?? '').join('\n').trim() || undefined
}
