import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildBundle, collectFiles, PersonaBuildError } from './build';

// Run from lambda/persona-chat. Prefers <repo>/persona/ (later) over docs/spec-ai/data/.
const repo = resolve(process.cwd(), '../..');
const dir = process.env.PERSONA_DATA_DIR
  ? resolve(process.env.PERSONA_DATA_DIR)
  : [resolve(repo, 'persona'), resolve(repo, 'docs/spec-ai/data')].find(existsSync);

try {
  if (!dir) throw new PersonaBuildError('no persona data directory found');
  const files = collectFiles(dir);
  const bundle = buildBundle(files);
  writeFileSync('persona-bundle.json', JSON.stringify(bundle, null, 2));
  console.log(`persona: ${files.length} files from ${dir}, core ~${bundle.coreTokens} tokens, version ${bundle.version}`);
  if (files.length === 0) console.warn('persona: WARNING no real persona files (only templates), bundle holds the system rules only');
} catch (e) {
  console.error(`persona build failed: ${(e as Error).message}`);
  process.exit(1);
}
