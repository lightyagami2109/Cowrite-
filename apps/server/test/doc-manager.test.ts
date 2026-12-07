import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { FastifyBaseLogger } from "fastify";
import { DocDeletedError, DocManager } from "../src/collab/doc-manager.js";
import type { Persistence } from "../src/collab/persistence.js";
import { sleep, waitFor } from "./helpers.js";

const silent = new Proxy({}, { get: () => () => {} }) as unknown as FastifyBaseLogger;

/** Persistence we can break on purpose, and slow down. */
class TestPersistence implements Persistence {
  failuresLeft = 0;
  delayMs = 0;
  saves = 0;
  stored = new Map<string, Uint8Array>();
  async load(docId: string) {
    return this.stored.get(docId) ?? null;
  }
  async save(docId: string, state: Uint8Array) {
    this.saves++;
    const delay = this.delayMs;
    if (delay) await sleep(delay);
    if (this.failuresLeft > 0) {
      this.failuresLeft--;
      throw new Error("database is down");
    }
    this.stored.set(docId, state);
  }
}

const textOf = (state: Uint8Array | undefined) => {
  const d = new Y.Doc();
  if (state) Y.applyUpdate(d, state);
  return d.getText("t").toString();
};

describe("DocManager", () => {
  it("retries failed saves and never unloads a doc with unsaved changes", async () => {
    const p = new TestPersistence();
    const m = new DocManager(p, 20, silent);
    const shared = await m.open("doc-a");
    p.failuresLeft = 3;
    shared.doc.getText("t").insert(0, "precious");
    m.release("doc-a"); // nobody connected: tries to save now and unload soon

    await sleep(300);
    // Saves are failing: still in memory, still dirty.
    expect(m.getLoaded("doc-a")).toBeDefined();
    expect(m.isDirty("doc-a")).toBe(true);

    // The retries go through, then the doc is unloaded.
    await waitFor(() => p.stored.has("doc-a") && m.getLoaded("doc-a") === undefined, 10_000);
    expect(textOf(p.stored.get("doc-a"))).toBe("precious");
  }, 15_000);

  it("runs saves one at a time, so an older state never overwrites a newer one", async () => {
    const p = new TestPersistence();
    const m = new DocManager(p, 10_000, silent);
    const shared = await m.open("doc-b");
    p.delayMs = 150;
    shared.doc.getText("t").insert(0, "first");
    const s1 = m.save("doc-b");
    shared.doc.getText("t").insert(5, " second");
    p.delayMs = 0;
    const s2 = m.save("doc-b");
    await Promise.all([s1, s2]);
    expect(textOf(p.stored.get("doc-b"))).toBe("first second");
    expect(m.isDirty("doc-b")).toBe(false);
    await m.closeAll();
  });

  it("does not bring back a deleted doc", async () => {
    const p = new TestPersistence();
    const m = new DocManager(p, 10_000, silent);
    await m.open("doc-c");
    m.discard("doc-c", 4404, "deleted");
    await expect(m.open("doc-c")).rejects.toBeInstanceOf(DocDeletedError);
  });

  it("closeAll saves unsaved changes before shutting down", async () => {
    const p = new TestPersistence();
    const m = new DocManager(p, 10_000, silent);
    const shared = await m.open("doc-d");
    shared.doc.getText("t").insert(0, "last words");
    await m.closeAll();
    expect(textOf(p.stored.get("doc-d"))).toBe("last words");
  });
});
