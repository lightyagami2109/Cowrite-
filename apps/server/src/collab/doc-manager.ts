import * as Y from "yjs";
import type { FastifyBaseLogger } from "fastify";
import { SharedDoc, type Identity } from "./shared-doc.js";
import type { Persistence } from "./persistence.js";

const PERSISTENCE_ORIGIN = Symbol("persistence");
const SAVE_DEBOUNCE_MS = 2_000;
const RETRY_MIN_MS = 2_000;
const RETRY_MAX_MS = 60_000;
/** How long a deleted doc id stays blocked, so a late connection cannot bring it back. */
const DISCARDED_TTL_MS = 60_000;

export class DocDeletedError extends Error {
  constructor() {
    super("Document was deleted");
  }
}

/**
 * Keeps only the documents people are using in RAM, and makes sure every
 * change reaches the database:
 * - loads a doc on first connect (one load even if many join at once)
 * - saves ~2 s after editing stops, one save at a time per doc (never out of order)
 * - a failed save is retried with backoff; a doc with unsaved changes is never unloaded
 * - unloads a doc DOC_IDLE_MS after the last person leaves
 */
export class DocManager {
  private readonly docs = new Map<string, SharedDoc>();
  private readonly loading = new Map<string, Promise<SharedDoc>>();
  private readonly idleTimers = new Map<string, NodeJS.Timeout>();
  private readonly saveTimers = new Map<string, NodeJS.Timeout>();
  /** Docs with changes not yet in the database, and a counter of changes per doc. */
  private readonly dirty = new Set<string>();
  private readonly revision = new Map<string, number>();
  private readonly retryDelay = new Map<string, number>();
  /** The save currently running for a doc; the next one waits for it. */
  private readonly saving = new Map<string, Promise<void>>();
  /** Number of API calls (snapshot / restore) currently using a doc. */
  private readonly borrowed = new Map<string, number>();
  private readonly discarded = new Set<string>();

  constructor(
    private readonly persistence: Persistence,
    private readonly idleMs: number,
    private readonly log: FastifyBaseLogger,
  ) {}

  async open(docId: string): Promise<SharedDoc> {
    if (this.discarded.has(docId)) throw new DocDeletedError();
    this.cancelIdle(docId);

    const existing = this.docs.get(docId);
    if (existing) return existing;

    const pending = this.loading.get(docId);
    if (pending) return pending;

    const promise = this.load(docId).finally(() => this.loading.delete(docId));
    this.loading.set(docId, promise);
    return promise;
  }

  private async load(docId: string): Promise<SharedDoc> {
    const shared = new SharedDoc(docId);
    const state = await this.persistence.load(docId);
    if (this.discarded.has(docId)) {
      shared.destroy();
      throw new DocDeletedError();
    }
    if (state) Y.applyUpdate(shared.doc, state, PERSISTENCE_ORIGIN);

    shared.doc.on("update", (_update: Uint8Array, origin: unknown) => {
      if (origin === PERSISTENCE_ORIGIN) return;
      this.dirty.add(docId);
      this.revision.set(docId, (this.revision.get(docId) ?? 0) + 1);
      this.scheduleSave(docId, SAVE_DEBOUNCE_MS);
    });

    this.docs.set(docId, shared);
    this.log.info({ docId }, "doc loaded");
    return shared;
  }

  /** Use a doc from an API route (it stays in RAM while fn runs). */
  async withDoc<T>(docId: string, fn: (shared: SharedDoc) => T | Promise<T>): Promise<T> {
    const shared = await this.open(docId);
    this.borrowed.set(docId, (this.borrowed.get(docId) ?? 0) + 1);
    try {
      return await fn(shared);
    } finally {
      const left = (this.borrowed.get(docId) ?? 1) - 1;
      if (left > 0) this.borrowed.set(docId, left);
      else this.borrowed.delete(docId);
      this.release(docId);
    }
  }

  getLoaded(docId: string): SharedDoc | undefined {
    return this.docs.get(docId);
  }

  isDirty(docId: string): boolean {
    return this.dirty.has(docId);
  }

  /** Call when a connection leaves; unloads the doc later if it is now unused. */
  release(docId: string): void {
    const shared = this.docs.get(docId);
    if (!shared || !this.isUnused(docId, shared)) return;
    // Last person left: save now, so lists show the latest title right away.
    if (this.dirty.has(docId)) void this.save(docId);
    this.armIdle(docId);
  }

  private armIdle(docId: string, delay = this.idleMs) {
    this.cancelIdle(docId);
    this.idleTimers.set(
      docId,
      setTimeout(() => void this.unload(docId), delay),
    );
  }

  private isUnused(docId: string, shared: SharedDoc) {
    return shared.conns.size === 0 && !this.borrowed.has(docId);
  }

  private scheduleSave(docId: string, delay: number): void {
    clearTimeout(this.saveTimers.get(docId));
    this.saveTimers.set(
      docId,
      setTimeout(() => void this.save(docId), delay),
    );
  }

  /** Save now. Saves of one doc run one after another, so an older state never overwrites a newer one. */
  save(docId: string): Promise<void> {
    clearTimeout(this.saveTimers.get(docId));
    this.saveTimers.delete(docId);
    const previous = this.saving.get(docId) ?? Promise.resolve();
    const next = previous.then(() => this.saveOnce(docId));
    this.saving.set(docId, next);
    void next.finally(() => {
      if (this.saving.get(docId) === next) this.saving.delete(docId);
    });
    return next;
  }

  private async saveOnce(docId: string): Promise<void> {
    const shared = this.docs.get(docId);
    if (!shared || !this.dirty.has(docId)) return;
    const revision = this.revision.get(docId) ?? 0;
    try {
      await this.persistence.save(docId, Y.encodeStateAsUpdate(shared.doc), shared.title);
      this.retryDelay.delete(docId);
      // Only clean if nothing changed while we were writing.
      if ((this.revision.get(docId) ?? 0) === revision) this.dirty.delete(docId);
    } catch (err) {
      const delay = Math.min((this.retryDelay.get(docId) ?? RETRY_MIN_MS / 2) * 2, RETRY_MAX_MS);
      this.retryDelay.set(docId, delay);
      this.log.error({ err, docId, retryInMs: delay }, "failed to save doc, will retry");
      if (!this.discarded.has(docId)) this.scheduleSave(docId, delay);
    }
  }

  private async unload(docId: string): Promise<void> {
    this.idleTimers.delete(docId);
    const shared = this.docs.get(docId);
    if (!shared || !this.isUnused(docId, shared)) return;
    if (this.dirty.has(docId)) await this.save(docId);
    // Someone joined while saving, or the save failed: keep it in memory and try later.
    if (!this.isUnused(docId, shared) || this.docs.get(docId) !== shared) return;
    if (this.dirty.has(docId)) {
      // Database trouble: wait at least as long as the save backoff before trying again.
      this.armIdle(docId, Math.max(this.idleMs, this.retryDelay.get(docId) ?? 0));
      return;
    }
    this.forget(docId);
    shared.destroy();
    this.log.info({ docId }, "doc unloaded");
  }

  private forget(docId: string) {
    this.docs.delete(docId);
    this.dirty.delete(docId);
    this.revision.delete(docId);
    this.retryDelay.delete(docId);
    clearTimeout(this.saveTimers.get(docId));
    this.saveTimers.delete(docId);
  }

  /** Disconnect one user from a doc (removed, or role changed so they reconnect with the new role). */
  disconnectUser(docId: string, userId: string, code: number, reason: string): void {
    this.docs.get(docId)?.closeUser(userId, code, reason);
  }

  /** New name or colour: use it for this user's cursor in every open doc. */
  updateIdentity(userId: string, identity: Identity): void {
    for (const shared of this.docs.values()) shared.updateIdentity(userId, identity);
  }

  /** The doc was deleted: kick everyone, drop it without saving, and block it for a while. */
  discard(docId: string, code: number, reason: string): void {
    this.discarded.add(docId);
    setTimeout(() => this.discarded.delete(docId), DISCARDED_TTL_MS).unref();
    this.cancelIdle(docId);
    const shared = this.docs.get(docId);
    this.forget(docId);
    if (!shared) return;
    shared.closeAll(code, reason);
    shared.destroy();
  }

  private cancelIdle(docId: string): void {
    const timer = this.idleTimers.get(docId);
    if (timer) {
      clearTimeout(timer);
      this.idleTimers.delete(docId);
    }
  }

  stats(): { openDocs: number; connections: number } {
    let connections = 0;
    for (const d of this.docs.values()) connections += d.conns.size;
    return { openDocs: this.docs.size, connections };
  }

  /** Save everything and free memory (used on shutdown). */
  async closeAll(): Promise<void> {
    for (const t of this.idleTimers.values()) clearTimeout(t);
    this.idleTimers.clear();
    await Promise.all([...this.dirty].map((id) => this.save(id)));
    await Promise.all([...this.saving.values()]);
    for (const t of this.saveTimers.values()) clearTimeout(t);
    this.saveTimers.clear();
    for (const shared of this.docs.values()) shared.destroy();
    this.docs.clear();
  }
}
