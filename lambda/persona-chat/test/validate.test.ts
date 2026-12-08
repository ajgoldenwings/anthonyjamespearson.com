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
  it('accepts up to 6 history entries, keeps the last 4, valid roles, alternating', () => {
    const h = (n: number) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `t${i}` }));
    const kept = ok({ message: 'm', history: h(6) }).history;
    expect(kept.map((e) => e.text)).toEqual(['t2', 't3', 't4', 't5']);
    expect(kept[0]!.role).toBe('user');
    expect(ok({ message: 'm', history: h(2) }).history).toHaveLength(2);
    bad({ message: 'm', history: h(7) });
    bad({ message: 'm', history: [{ role: 'system', text: 'x' }] });
    bad({ message: 'm', history: [{ role: 'assistant', text: 'x' }] });
    bad({ message: 'm', history: [{ role: 'user', text: 'x' }] }); // must end with assistant
    bad({ message: 'm', history: 'x' });
  });
  it('truncates an over-long history entry instead of rejecting it', () => {
    const r = ok({ message: 'm', history: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'x'.repeat(5000) }] });
    expect(r.history).toHaveLength(2);
    expect(r.history[1]!.text).toHaveLength(1000);
    // a surrogate pair cut in half is dropped, not left dangling
    const emoji = ok({ message: 'm', history: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'a'.repeat(999) + '\u{1F600}' }] });
    expect(emoji.history[1]!.text).toBe('a'.repeat(999));
    bad({ message: 'm', history: [{ role: 'user', text: '\u200B' }, { role: 'assistant', text: 'a' }] });
  });
  it('strips zero-width, bidi and tag characters', () => {
    expect(ok({ message: 'a\u200Bb\u202Ec\u2060d\u{E0041}e' }).message).toBe('abcde');
  });
  it('rejects a bad conversation id and strips control characters', () => {
    bad({ message: 'm', conversationId: 'not-a-uuid' });
    expect(ok({ message: 'a\u0000b' }).message).toBe('ab');
  });
});
