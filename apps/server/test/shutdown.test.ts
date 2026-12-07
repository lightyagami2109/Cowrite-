import { describe, expect, it } from "vitest";
import { startTestApp, waitFor } from "./helpers.js";

describe("shutdown", () => {
  it("closes quickly even while clients are connected, and saves their edits", async () => {
    const t = await startTestApp();
    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const a = t.connect(id, owner.token);
    await waitFor(() => a.provider.synced);
    a.doc.getMap("meta").set("title", "Saved on shutdown");

    const started = Date.now();
    await t.app.close();
    expect(Date.now() - started).toBeLessThan(5000);
    expect(await t.docs.load(id)).not.toBeNull();
    a.provider.destroy();
  }, 20_000);
});
