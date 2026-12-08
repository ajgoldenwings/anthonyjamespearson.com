import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PersonaBundle, PersonaLoader } from './types';

/** Reads persona-bundle.json that is zipped next to the handler. */
export class BundlePersonaLoader implements PersonaLoader {
  private cached?: Promise<PersonaBundle>;
  constructor(private readonly path = process.env.PERSONA_BUNDLE_PATH ?? join(__dirname, 'persona-bundle.json')) {}

  load(): Promise<PersonaBundle> {
    // Cached per container. A failed read is not cached.
    this.cached ??= readFile(this.path, 'utf8')
      .then((s) => JSON.parse(s) as PersonaBundle)
      .catch((e) => {
        this.cached = undefined;
        throw e;
      });
    return this.cached;
  }
}

/**
 * shortcut: s3 source is a stub behind the interface (spec section 13). Implement in Phase 5:
 * GetObject on PERSONA_S3_BUCKET/PERSONA_S3_PREFIX + persona-bundle.json, cache per container,
 * and grant s3:GetObject on that prefix in CDK.
 */
export class S3PersonaLoader implements PersonaLoader {
  load(): Promise<PersonaBundle> {
    return Promise.reject(new Error('PERSONA_SOURCE=s3 is not implemented yet'));
  }
}

export function createPersonaLoader(source: 'bundle' | 's3'): PersonaLoader {
  return source === 's3' ? new S3PersonaLoader() : new BundlePersonaLoader();
}
