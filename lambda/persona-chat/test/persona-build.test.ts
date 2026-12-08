import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_INPUT_TOKENS } from '../src/budget';
import { buildBundle, collectFiles, parseFrontMatter, PersonaBuildError, worstCaseInputTokens } from '../src/persona/build';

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
  it('puts boundaries in the system prompt only, not again in the core', () => {
    const b = buildBundle([fm('boundaries', 'NO-POLITICS'), fm('bio', 'bio')]);
    expect(b.systemPrompt).toContain('NO-POLITICS');
    expect(b.core).not.toContain('NO-POLITICS');
  });
  it('fails when the worst-case total input exceeds the token limit', () => {
    const big = fm('faq', 'x'.repeat(MAX_INPUT_TOKENS * 4));
    expect(() => buildBundle([big])).toThrow(PersonaBuildError);
    expect(() => buildBundle([big])).toThrow(/limit is 6000/);
  });
  it('counts system prompt, snippets, history and message, not just the core', () => {
    const base = worstCaseInputTokens('', '', []);
    expect(base).toBeGreaterThan(1000); // history + message + framing alone
    const voice = fm('voice', 'x'.repeat(MAX_INPUT_TOKENS * 4)); // system prompt only, no core
    expect(() => buildBundle([voice])).toThrow(/limit is 6000/);
    expect(worstCaseInputTokens('', '', [{ type: 'topic', tags: [], text: '', tokens: 9999 }])).toBe(base + 1500);
  });
  it('estimates conservatively (3.5 characters per token)', () => {
    expect(buildBundle([fm('bio', 'x'.repeat(350))]).coreTokens).toBe(102); // "## bio\n" adds 7 characters
  });
  it('does not count tier-2 content beyond the snippet budget', () => {
    expect(() => buildBundle([fm('topic', 'x'.repeat(100000))])).not.toThrow();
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
  it.each([
    'TODO write this',
    'Born in TBD.',
    'I live in [your city here].',
    'Skills: [add skills]',
    'Contact [Insert email]',
    'Hello <name>, welcome',
  ])('rejects leftover placeholder prose: %s', (body) => {
    expect(() => fm('bio', body)).toThrow(/placeholders/);
  });
  it('accepts normal prose, links, and angle brackets inside code', () => {
    expect(() => fm('bio', 'I like [my site](https://example.com), a < b, and `Array<string>`.\n\n```ts\nconst x: Map<a, b>;\n```')).not.toThrow();
  });
  it('the repo persona data compiles within the total input token budget', () => {
    const files = collectFiles(join(__dirname, '../../../docs/spec-ai/data'));
    expect(files.length).toBeGreaterThan(0);
    expect(() => buildBundle(files)).not.toThrow();
  });
});

describe('cost constants shared with the CDK stack', () => {
  const cs = readFileSync(join(__dirname, '../../../infrastructure/src/Infrastructure/Constructs/PersonaChatConstructs/PersonaChatConstruct.cs'), 'utf8');
  const num = (name: string) => Number(new RegExp(`${name}\\s*=\\s*([\\d_]+)`).exec(cs)?.[1]?.replace(/_/g, ''));
  it('C# repeats the same numbers as budget.ts', async () => {
    const b = await import('../src/budget');
    expect(num('MaxInputTokens')).toBe(b.MAX_INPUT_TOKENS);
    expect(num('InputNanoUsdPerToken')).toBe(b.INPUT_NANO_USD_PER_TOKEN);
    expect(num('OutputNanoUsdPerToken')).toBe(b.OUTPUT_NANO_USD_PER_TOKEN);
    expect(num('ModelBudgetNanoUsd')).toBe(b.MODEL_BUDGET_NANO_USD);
    expect(num('BudgetDays')).toBe(b.BUDGET_DAYS);
    expect(num('MaxOutputTokens')).toBe(300);
  });
  it('the default cap is floor(4.00 / 31 / $0.000252) = 512', async () => {
    const b = await import('../src/budget');
    expect(b.worstCaseNanoUsdPerTurn(300)).toBe(252_000);
    expect(b.globalDailyCapFor(300)).toBe(512);
  });
});
