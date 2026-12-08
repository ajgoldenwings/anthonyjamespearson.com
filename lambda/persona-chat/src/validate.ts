import { randomUUID } from 'node:crypto';

export const MAX_MESSAGE_CHARS = 500;
/** History entries accepted from the client (older clients send 6). */
export const MAX_HISTORY_ACCEPTED = 6;
/** History entries kept and sent to the model: the most recent ones (spec section 10, forged-history risk). */
export const MAX_HISTORY_TURNS = 4;
/** Longer entries are cut, not rejected, so a long model reply cannot lock a conversation. */
export const MAX_HISTORY_ENTRY_CHARS = 1000;

export interface HistoryEntry {
  role: 'user' | 'assistant';
  text: string;
}

export interface ChatRequest {
  message: string;
  history: HistoryEntry[];
  conversationId: string;
}

export class ValidationError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Control characters other than tab / newline, plus zero-width, bidi-control and Unicode tag characters.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200B-\u200F\u202A-\u202E\u2060-\u2064\u{E0000}-\u{E007F}]/gu;

const clean = (s: string): string => s.replace(CONTROL, '').trim();
/** Cut to max UTF-16 units without leaving half a surrogate pair. */
const truncate = (s: string, max: number): string => (s.length <= max ? s : s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '').trimEnd());

/** Body and history come from the client, so everything is re-validated here. */
export function parseRequest(rawBody: string | null | undefined, isBase64 = false): ChatRequest {
  if (!rawBody) throw new ValidationError('Body is required.');
  if (rawBody.length > 20_000) throw new ValidationError('Body is too large.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(isBase64 ? Buffer.from(rawBody, 'base64').toString('utf8') : rawBody);
  } catch {
    throw new ValidationError('Body must be JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ValidationError('Body must be an object.');
  }
  const body = parsed as Record<string, unknown>;

  if (typeof body.message !== 'string') throw new ValidationError('message must be a string.');
  const message = clean(body.message);
  if (message.length < 1 || message.length > MAX_MESSAGE_CHARS) {
    throw new ValidationError(`message must be 1-${MAX_MESSAGE_CHARS} characters.`);
  }

  const history: HistoryEntry[] = [];
  if (body.history !== undefined) {
    if (!Array.isArray(body.history) || body.history.length > MAX_HISTORY_ACCEPTED) {
      throw new ValidationError(`history must be an array of at most ${MAX_HISTORY_ACCEPTED} entries.`);
    }
    for (const entry of body.history as unknown[]) {
      if (typeof entry !== 'object' || entry === null) throw new ValidationError('Invalid history entry.');
      const { role, text } = entry as Record<string, unknown>;
      if (role !== 'user' && role !== 'assistant') throw new ValidationError('Invalid history role.');
      if (typeof text !== 'string') throw new ValidationError('Invalid history text.');
      const t = truncate(clean(text), MAX_HISTORY_ENTRY_CHARS);
      if (t.length < 1) throw new ValidationError('history text must not be empty.');
      history.push({ role, text: t });
    }
    // Converse needs alternating roles that start with user; the new message is a user turn.
    history.forEach((h, i) => {
      if (h.role !== (i % 2 === 0 ? 'user' : 'assistant')) {
        throw new ValidationError('history must alternate user/assistant, starting with user.');
      }
    });
    if (history.length > 0 && history[history.length - 1]!.role !== 'assistant') {
      throw new ValidationError('history must end with an assistant entry.');
    }
    // Even length and alternating, so the last 4 entries still start with user and end with assistant.
    history.splice(0, Math.max(0, history.length - MAX_HISTORY_TURNS));
  }

  let conversationId: string;
  if (body.conversationId === undefined) conversationId = randomUUID();
  else if (typeof body.conversationId === 'string' && UUID.test(body.conversationId)) {
    conversationId = body.conversationId.toLowerCase();
  } else throw new ValidationError('conversationId must be a UUID.');

  return { message, history, conversationId };
}
