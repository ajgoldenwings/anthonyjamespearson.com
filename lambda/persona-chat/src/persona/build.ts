import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { estimateTokens, MAX_INPUT_TOKENS } from '../budget';
import { MAX_SNIPPETS, SNIPPET_TOKEN_BUDGET } from '../prompt';
import { MAX_HISTORY_ENTRY_CHARS, MAX_HISTORY_TURNS, MAX_MESSAGE_CHARS } from '../validate';
import { SYSTEM_RULES } from './rules';
import type { PersonaBundle, Tier2Entry } from './types';

// boundaries and voice go in the system prompt only; they are not repeated in the core.
const CORE_TYPES = ['profile', 'bio', 'faq', 'links'] as const;
const TIER2_TYPES = ['topic', 'articles-digest', 'project', 'post'] as const;
const OTHER_TYPES = ['boundaries', 'voice', 'interests'] as const;

/** Role framing and the reference-data wrapper that buildPrompt adds around the text. */
const PROMPT_OVERHEAD_TOKENS = 100;

export class PersonaBuildError extends Error {}

export interface PersonaFile {
  path: string;
  type: string;
  tags: string[];
  body: string;
}

/** Template and README files are documentation, never persona content. */
export const isPersonaSource = (name: string): boolean =>
  name.endsWith('.md') && !/\.template\.md$/i.test(name) && name.toLowerCase() !== 'readme.md';

/** Leftover template text: dates, `Label: <...>` lines, TODO/TBD, [your ...]/[add ...]/[insert ...], and <...> in prose. */
export function hasPlaceholder(text: string, body: string): boolean {
  const prose = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  return (
    /YYYY-MM-DD/.test(text) ||
    /^\s*[-*]?\s*[A-Za-z ]+:\s*<[^>]+>\s*$/m.test(body) ||
    /\b(TODO|TBD)\b/.test(prose) ||
    /\[[^\]\n]*\b(your|add|insert)\b[^\]\n]*\]/i.test(prose) ||
    /<[^<>\n]+>/.test(prose)
  );
}

export function parseFrontMatter(path: string, text: string): PersonaFile {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new PersonaBuildError(`${path}: missing front matter`);
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]!] = kv[2]!.trim();
  }
  const type = meta.type;
  if (!type) throw new PersonaBuildError(`${path}: front matter needs a type`);
  const known: readonly string[] = [...CORE_TYPES, ...TIER2_TYPES, ...OTHER_TYPES];
  if (!known.includes(type)) throw new PersonaBuildError(`${path}: unknown type "${type}"`);
  const body = m[2]!.trim();
  if (hasPlaceholder(text, body)) {
    throw new PersonaBuildError(`${path}: still contains template placeholders`);
  }
  const tagMatch = /^\[(.*)\]$/.exec(meta.tags ?? '');
  const tags = tagMatch ? tagMatch[1]!.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean) : [];
  return { path, type, tags, body };
}

export function collectFiles(dir: string): PersonaFile[] {
  const out: PersonaFile[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) {
        if (name.startsWith('_')) continue; // _private etc.
        walk(p);
      } else if (isPersonaSource(name)) {
        out.push(parseFrontMatter(p, readFileSync(p, 'utf8')));
      }
    }
  };
  walk(dir);
  return out;
}

/**
 * Worst-case input tokens for one turn: system + core + the largest snippets that can be picked + the longest allowed
 * history + the longest message + framing. The build fails above the limit, so the daily cap math (budget.ts) holds.
 */
export function worstCaseInputTokens(systemPrompt: string, core: string, tier2: Tier2Entry[]): number {
  const biggest = tier2.map((t) => t.tokens).sort((a, b) => b - a).slice(0, MAX_SNIPPETS);
  const snippets = Math.min(SNIPPET_TOKEN_BUDGET, biggest.reduce((a, b) => a + b, 0));
  const history = MAX_HISTORY_TURNS * estimateTokens('x'.repeat(MAX_HISTORY_ENTRY_CHARS));
  const message = estimateTokens('x'.repeat(MAX_MESSAGE_CHARS));
  return estimateTokens(systemPrompt) + estimateTokens(core) + snippets + history + message + PROMPT_OVERHEAD_TOKENS;
}

export function buildBundle(files: PersonaFile[], maxInputTokens = MAX_INPUT_TOKENS): PersonaBundle {
  const ofType = (...types: string[]) => files.filter((f) => types.includes(f.type));
  const section = (f: PersonaFile) => `## ${f.type}\n${f.body}`;

  const core = CORE_TYPES.flatMap((t) => ofType(t)).map(section).join('\n\n');
  const coreTokens = estimateTokens(core);

  const systemPrompt = [SYSTEM_RULES, ...ofType('boundaries', 'voice').map(section)].join('\n\n');

  const tier2: Tier2Entry[] = ofType(...TIER2_TYPES).map((f) => ({
    type: f.type,
    tags: f.tags,
    text: f.body,
    tokens: estimateTokens(f.body),
  }));

  const worst = worstCaseInputTokens(systemPrompt, core, tier2);
  if (worst > maxInputTokens) {
    throw new PersonaBuildError(
      `worst-case input is about ${worst} tokens per turn (system ${estimateTokens(systemPrompt)}, core ${coreTokens}), limit is ${maxInputTokens}`,
    );
  }

  const version = createHash('sha256')
    .update(JSON.stringify({ systemPrompt, core, tier2 }))
    .digest('hex')
    .slice(0, 12);
  return { version, systemPrompt, core, coreTokens, tier2 };
}
