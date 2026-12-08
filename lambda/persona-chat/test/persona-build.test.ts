import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBundle, collectFiles, CORE_TOKEN_LIMIT, parseFrontMatter, PersonaBuildError } from '../src/persona/build';

const fm = (type: string, body: string) => parseFrontMatter('f.md', `---\ntype: ${type}\n---\n${body}`);

describe('persona build', () => {
  it('builds a bundle with a token estimate and a stable version hash', () => {
    const files = [fm('bio', 'I build things.'), fm('boundaries', '## Deflect these topics\n- politics'), fm('topic', 'A topic')];
    const a = buildBundle(files);
    expect(a.coreTokens).toBeGreaterThan(0);
    expect(a.core).toContain('I build things.');
    expect(a.systemPrompt).toContain('politics');
    expect(a.tier2).toHaveLength(1);
    expect(buildBundle(files).version).toBe(a.version);
    expect(buildBundle([fm('bio', 'different')]).version).not.toBe(a.version);
  });
  it('fails when the always-on core exceeds the token limit', () => {
    const big = fm('faq', 'x'.repeat(CORE_TOKEN_LIMIT * 4 + 8));
    expect(() => buildBundle([big])).toThrow(PersonaBuildError);
    expect(() => buildBundle([big])).toThrow(/limit is 8000/);
  });
  it('does not count tier-2 content against the core limit', () => {
    expect(() => buildBundle([fm('topic', 'x'.repeat(CORE_TOKEN_LIMIT * 8))])).not.toThrow();
  });
  it('skips templates and READMEs, and rejects unfilled placeholders or unknown types', () => {
    const dir = mkdtempSync(join(tmpdir(), 'persona-'));
    mkdirSync(join(dir, 'bio'));
    writeFileSync(join(dir, 'bio', 'README.md'), 'docs');
    writeFileSync(join(dir, 'bio', 'bio-short.template.md'), '---\ntype: bio\nupdated: YYYY-MM-DD\n---\n<150 words>');
    expect(collectFiles(dir)).toEqual([]);
    writeFileSync(join(dir, 'bio', 'bio.md'), '---\ntype: bio\nupdated: YYYY-MM-DD\n---\nreal');
    expect(() => collectFiles(dir)).toThrow(/placeholders/);
    expect(() => fm('mystery', 'x')).toThrow(/unknown type/);
    expect(() => parseFrontMatter('f.md', 'no front matter')).toThrow(/front matter/);
  });
  it('the repo persona data compiles within the core token budget', () => {
    const files = collectFiles(join(__dirname, '../../../docs/spec-ai/data'));
    expect(files.length).toBeGreaterThan(0);
    expect(buildBundle(files).coreTokens).toBeLessThanOrEqual(CORE_TOKEN_LIMIT);
  });
});
