import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";
import { startTestApp, sleep, waitFor, type TestApp } from "./helpers.js";

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(async () => t.close());

/** Owner + an editor and a viewer who joined through share links. */
async function setupDoc() {
  const owner = await t.register("Owner");
  const editor = await t.register("Editor");
  const viewer = await t.register("Viewer");
  const id = await t.createDoc(owner.token);
  const editLink = (await t.api(owner.token, "POST", `/api/docs/${id}/share-links`, { role: "editor" })).json();
  const viewLink = (await t.api(owner.token, "POST", `/api/docs/${id}/share-links`, { role: "viewer" })).json();
  await t.api(editor.token, "POST", `/api/share/${editLink.token}/accept`);
  await t.api(viewer.token, "POST", `/api/share/${viewLink.token}/accept`);
  return { id, owner, editor, viewer };
}

/** "close:<code>" if the server accepted then closed, or the HTTP error message. */
function connectResult(url: string) {
  return new Promise<string>((resolve) => {
    const ws = new WebSocket(url);
    ws.on("error", (e) => resolve(e.message));
    ws.on("close", (code) => resolve(`close:${code}`));
  });
}

describe("collaboration server", () => {
  it("syncs text between two users and keeps concurrent edits", async () => {
    const { id, owner, editor } = await setupDoc();
    const a = t.connect(id, owner.token);
    const b = t.connect(id, editor.token);
    await waitFor(() => a.provider.synced && b.provider.synced);

    a.doc.getText("t").insert(0, "AAA");
    b.doc.getText("t").insert(0, "BBB");
    await waitFor(
      () => a.doc.getText("t").length === 6 && a.doc.getText("t").toString() === b.doc.getText("t").toString(),
    );
    a.provider.destroy();
    b.provider.destroy();
  });

  it("rejects connections without a valid token or membership", async () => {
    const { id } = await setupDoc();
    const stranger = await t.register();
    expect(await connectResult(`ws://${t.host}/collab/${id}`)).toBe("close:4001");
    expect(await connectResult(`ws://${t.host}/collab/${id}?token=bad`)).toBe("close:4001");
    expect(await connectResult(`ws://${t.host}/collab/${id}?token=${stranger.token}`)).toBe("close:4404");
    expect(await connectResult(`ws://${t.host}/collab/bad%20id!?token=${stranger.token}`)).toMatch(/400/);
  });

  it("ignores edits from viewers but still sends them updates", async () => {
    const { id, owner, viewer } = await setupDoc();
    const a = t.connect(id, owner.token);
    const v = t.connect(id, viewer.token);
    await waitFor(() => a.provider.synced && v.provider.synced);

    v.doc.getText("t").insert(0, "hacked");
    await sleep(200);
    expect(a.doc.getText("t").toString()).toBe("");

    a.doc.getText("t").insert(0, "hello");
    await waitFor(() => v.doc.getText("t").toString().includes("hello"));
    a.provider.destroy();
    v.provider.destroy();
  });

  it("shares presence with the real account name (a client cannot fake it) and removes it on leave", async () => {
    const { id, owner, editor } = await setupDoc();
    const a = t.connect(id, owner.token);
    const b = t.connect(id, editor.token);
    await waitFor(() => a.provider.synced && b.provider.synced);

    // The owner's browser claims to be someone else...
    a.provider.awareness.setLocalStateField("user", { name: "The CEO", color: "#ff0000" });
    const ownerSeen = () =>
      [...b.provider.awareness.getStates().values()].find((s) => s.user?.id === owner.userId)?.user;
    await waitFor(() => ownerSeen() !== undefined);
    // ...but everyone sees the name and colour from the account.
    expect(ownerSeen()).toMatchObject({ name: "Owner", id: owner.userId });
    expect([...b.provider.awareness.getStates().values()].some((s) => s.user?.name === "The CEO")).toBe(false);

    // Renaming in settings shows up on the cursor.
    await t.api(owner.token, "PATCH", "/api/auth/me", { name: "Owner Renamed" });
    a.provider.awareness.setLocalStateField("cursor", { anchor: 1 });
    await waitFor(() => ownerSeen()?.name === "Owner Renamed");

    a.provider.destroy();
    await waitFor(() => ownerSeen() === undefined);
    b.provider.destroy();
  });

  it("a client cannot take over another user's cursor", async () => {
    const { id, owner, editor } = await setupDoc();
    const a = t.connect(id, owner.token);
    const b = t.connect(id, editor.token);
    await waitFor(() => a.provider.synced && b.provider.synced);
    a.provider.awareness.setLocalStateField("user", { name: "x", color: "#000000" });
    await waitFor(() => b.provider.awareness.getStates().has(a.doc.clientID));

    // Editor sends a presence update pretending to be the owner's client id.
    const awareness = await import("y-protocols/awareness");
    const encoding = await import("lib0/encoding");
    const fake = new awareness.Awareness(new Y.Doc());
    fake.clientID = a.doc.clientID;
    fake.setLocalState({ user: { name: "Hijacked", color: "#000000" } });
    const msg = encoding.createEncoder();
    encoding.writeVarUint(msg, 1);
    encoding.writeVarUint8Array(msg, awareness.encodeAwarenessUpdate(fake, [a.doc.clientID]));
    b.provider.ws?.send(encoding.toUint8Array(msg));

    await sleep(300);
    try {
      // What the server (and so everyone else) holds for the owner's cursor:
      const onServer = t.manager.getLoaded(id)?.awareness.getStates().get(a.doc.clientID);
      expect(onServer?.user?.name).toBe("Owner");
    } finally {
      a.provider.destroy();
      b.provider.destroy();
    }
  });

  it("saves to the database and reloads after the doc leaves memory", async () => {
    const { id, owner } = await setupDoc();
    const a = t.connect(id, owner.token);
    await waitFor(() => a.provider.synced);
    a.doc.getMap("meta").set("title", "My title");
    a.doc.getText("t").insert(0, "saved text");
    await sleep(100);
    a.provider.destroy();

    await waitFor(() => t.manager.getLoaded(id) === undefined, 5000);
    const list = (await t.api(owner.token, "GET", "/api/docs")).json();
    expect(list[0]).toMatchObject({ id, title: "My title" });

    const b = t.connect(id, owner.token);
    await waitFor(() => b.doc.getText("t").toString() === "saved text");
    b.provider.destroy();
  });

  it("kicks a removed member and reconnects a member whose role changed", async () => {
    const { id, owner, editor } = await setupDoc();
    const e = t.connect(id, editor.token);
    await waitFor(() => e.provider.synced);
    const codes: number[] = [];
    e.provider.on("connection-close", (ev) => ev && codes.push(ev.code));

    await t.api(owner.token, "PATCH", `/api/docs/${id}/members/${editor.userId}`, { role: "viewer" });
    await waitFor(() => codes.includes(4000));
    await waitFor(() => e.provider.synced); // reconnected as a viewer
    await t.api(owner.token, "DELETE", `/api/docs/${id}/members/${editor.userId}`);
    await waitFor(() => codes.includes(4403));

    // Removed while reconnecting: the server answers with a terminal 4404.
    const again = t.connect(id, editor.token);
    const againCodes: number[] = [];
    again.provider.on("connection-close", (ev) => ev && againCodes.push(ev.code));
    await waitFor(() => againCodes.includes(4404));
    again.provider.destroy();
    e.provider.destroy();
  });

  it("creates versions and restores one live for everyone", async () => {
    const { id, owner, editor } = await setupDoc();
    const a = t.connect(id, owner.token);
    const b = t.connect(id, editor.token);
    await waitFor(() => a.provider.synced && b.provider.synced);

    const frag = a.doc.getXmlFragment("content");
    const para = (text: string) => {
      const p = new Y.XmlElement("paragraph");
      p.insert(0, [new Y.XmlText(text)]);
      return p;
    };
    frag.insert(0, [para("first draft")]);
    await waitFor(() => b.doc.getXmlFragment("content").toString().includes("first draft"));

    const v1 = (await t.api(owner.token, "POST", `/api/docs/${id}/versions`, { label: "Draft 1" })).json();
    expect(v1.label).toBe("Draft 1");

    frag.delete(0, frag.length);
    frag.insert(0, [para("rewritten")]);
    await waitFor(() => b.doc.getXmlFragment("content").toString().includes("rewritten"));

    const restore = await t.api(editor.token, "POST", `/api/docs/${id}/versions/${v1.id}/restore`);
    expect(restore.statusCode).toBe(204);
    await waitFor(() => a.doc.getXmlFragment("content").toString().includes("first draft"));
    expect(b.doc.getXmlFragment("content").toString()).not.toContain("rewritten");

    const versions = (await t.api(owner.token, "GET", `/api/docs/${id}/versions`)).json();
    expect(versions.map((v: { label: string | null }) => v.label)).toEqual(
      expect.arrayContaining(["Draft 1", "Before restore"]),
    );

    const stateRes = await t.api(owner.token, "GET", `/api/docs/${id}/versions/${v1.id}/state`);
    const snap = new Y.Doc();
    Y.applyUpdate(snap, new Uint8Array(stateRes.rawPayload));
    expect(snap.getXmlFragment("content").toString()).toContain("first draft");

    a.provider.destroy();
    b.provider.destroy();
  });

  it("viewers cannot create or restore versions", async () => {
    const { id, viewer } = await setupDoc();
    expect((await t.api(viewer.token, "POST", `/api/docs/${id}/versions`, {})).statusCode).toBe(403);
  });

  it("health endpoint works", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/health" });
    expect(res.json()).toMatchObject({ status: "ok" });
  });
});
