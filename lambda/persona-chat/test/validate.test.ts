import { describe, expect, it } from 'vitest';
import { parseRequest, ValidationError } from '../src/validate';

const ok = (b: unknown) => parseRequest(JSON.stringify(b));
const bad = (b: unknown) => expect(() => ok(b)).toThrow(ValidationError);

describe('parseRequest', () => {
  it('accepts a minimal request and generates a conversation id', () => {
    const r = ok({ message: '  hi  ' });
    expect(r.message).toBe('hi');
    expect(r.history).toEqual([]);
    expect(r.conversationId).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('enforces message length', () => {
    bad({ message: '' });
    bad({ message: '   ' });
    bad({ message: 'x'.repeat(501) });
    expect(ok({ message: 'x'.repeat(500) }).message).toHaveLength(500);
    bad({ message: 5 });
  });
  it('rejects non-JSON, arrays, and missing body', () => {
    expect(() => parseRequest('nope')).toThrow(ValidationError);
    expect(() => parseRequest('[]')).toThrow(ValidationError);
    expect(() => parseRequest(undefined)).toThrow(ValidationError);
  });
  it('caps history at 6 entries, 1500 chars each, valid roles, alternating', () => {
    const h = (n: number) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 't' }));
    expect(ok({ message: 'm', history: h(6) }).history).toHaveLength(6);
    bad({ message: 'm', history: h(7) });
    bad({ message: 'm', history: [{ role: 'user', text: 'x'.repeat(1501) }, { role: 'assistant', text: 'a' }] });
    bad({ message: 'm', history: [{ role: 'system', text: 'x' }] });
    bad({ message: 'm', history: [{ role: 'assistant', text: 'x' }] });
    bad({ message: 'm', history: [{ role: 'user', text: 'x' }] }); // must end with assistant
    bad({ message: 'm', history: 'x' });
  });
  it('rejects a bad conversation id and strips control characters', () => {
    bad({ message: 'm', conversationId: 'not-a-uuid' });
    expect(ok({ message: 'a\u0000b' }).message).toBe('ab');
  });
});
