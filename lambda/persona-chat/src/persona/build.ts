import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SYSTEM_RULES } from './rules';
import type { PersonaBundle, Tier2Entry } from './types';

/** Spec section 13: the build fails if the always-on core exceeds 8k tokens. */
export const CORE_TOKEN_LIMIT = 8000;

const CORE_TYPES = ['profile', 'bio', 'boundaries', 'faq', 'links'] as const;
const TIER2_TYPES = ['topic', 'articles-digest', 'project', 'post'] as const;
const OTHER_TYPES = ['voice', 'interests'] as const;

export const estimateTokens = (s: string): number => Math.ceil(s.length / 4);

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
  if (/YYYY-MM-DD/.test(text) || /^\s*[-*]?\s*[A-Za-z ]+:\s*<[^>]+>\s*$/m.test(body)) {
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

export function buildBundle(files: PersonaFile[], coreLimit = CORE_TOKEN_LIMIT): PersonaBundle {
  const ofType = (...types: string[]) => files.filter((f) => types.includes(f.type));
  const section = (f: PersonaFile) => `## ${f.type}\n${f.body}`;

  const core = CORE_TYPES.flatMap((t) => ofType(t)).map(section).join('\n\n');
  const coreTokens = estimateTokens(core);
  if (coreTokens > coreLimit) {
    throw new PersonaBuildError(`always-on core is about ${coreTokens} tokens, limit is ${coreLimit}`);
  }

  const systemPrompt = [SYSTEM_RULES, ...ofType('boundaries', 'voice').map(section)].join('\n\n');

  const tier2: Tier2Entry[] = ofType(...TIER2_TYPES).map((f) => ({
    type: f.type,
    tags: f.tags,
    text: f.body,
    tokens: estimateTokens(f.body),
  }));

  const version = createHash('sha256')
    .update(JSON.stringify({ systemPrompt, core, tier2 }))
    .digest('hex')
    .slice(0, 12);
  return { version, systemPrompt, core, coreTokens, tier2 };
}
