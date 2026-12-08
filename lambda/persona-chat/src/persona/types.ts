export interface Tier2Entry {
  type: string;
  tags: string[];
  text: string;
  tokens: number;
}

export interface PersonaBundle {
  /** sha256 of the content, first 12 hex chars. Stored with every transcript. */
  version: string;
  /** Rules + boundaries + voice. Goes in the system role. */
  systemPrompt: string;
  /** Always-on core: profile, bio, boundaries, faq, links. Sent as labelled reference data. */
  core: string;
  coreTokens: number;
  /** Optional snippets picked per message by keyword. */
  tier2: Tier2Entry[];
}

export interface PersonaLoader {
  load(): Promise<PersonaBundle>;
}
