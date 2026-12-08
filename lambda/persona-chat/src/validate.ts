import { randomUUID } from 'node:crypto';

export const MAX_MESSAGE_CHARS = 500;
export const MAX_HISTORY_TURNS = 6;
export const MAX_HISTORY_ENTRY_CHARS = 1500;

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
// Control characters other than tab / newline.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const clean = (s: string): string => s.replace(CONTROL, '').trim();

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
    if (!Array.isArray(body.history) || body.history.length > MAX_HISTORY_TURNS) {
      throw new ValidationError(`history must be an array of at most ${MAX_HISTORY_TURNS} entries.`);
    }
    for (const entry of body.history as unknown[]) {
      if (typeof entry !== 'object' || entry === null) throw new ValidationError('Invalid history entry.');
      const { role, text } = entry as Record<string, unknown>;
      if (role !== 'user' && role !== 'assistant') throw new ValidationError('Invalid history role.');
      if (typeof text !== 'string') throw new ValidationError('Invalid history text.');
      const t = clean(text);
      if (t.length < 1 || t.length > MAX_HISTORY_ENTRY_CHARS) {
        throw new ValidationError(`history text must be 1-${MAX_HISTORY_ENTRY_CHARS} characters.`);
      }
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
  }

  let conversationId: string;
  if (body.conversationId === undefined) conversationId = randomUUID();
  else if (typeof body.conversationId === 'string' && UUID.test(body.conversationId)) {
    conversationId = body.conversationId.toLowerCase();
  } else throw new ValidationError('conversationId must be a UUID.');

  return { message, history, conversationId };
}
