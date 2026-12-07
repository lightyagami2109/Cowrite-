/**
 * Where document content is stored between sessions.
 * DocsService implements this with Postgres; MemoryPersistence is for quick tests.
 */
export interface Persistence {
  /** Full Yjs state of a document, or null if it has never been saved. */
  load(docId: string): Promise<Uint8Array | null>;
  /** Save the full Yjs state (and the title, so lists can show it without loading Yjs). */
  save(docId: string, state: Uint8Array, title: string): Promise<void>;
}

export class MemoryPersistence implements Persistence {
  readonly store = new Map<string, { state: Uint8Array; title: string }>();

  async load(docId: string): Promise<Uint8Array | null> {
    return this.store.get(docId)?.state ?? null;
  }

  async save(docId: string, state: Uint8Array, title: string): Promise<void> {
    this.store.set(docId, { state, title });
  }
}
