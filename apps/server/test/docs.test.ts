import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "./helpers.js";

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(async () => t.close());

describe("documents and sharing", () => {
  it("creates, lists and fetches a document", async () => {
    const owner = await t.register("Owner");
    const id = await t.createDoc(owner.token);
    const list = await t.api(owner.token, "GET", "/api/docs");
    expect(list.json()).toEqual([expect.objectContaining({ id, role: "owner", ownerName: "Owner" })]);
    const detail = await t.api(owner.token, "GET", `/api/docs/${id}`);
    expect(detail.json()).toMatchObject({ id, role: "owner" });
  });

  it("hides documents from non-members (404, not 403)", async () => {
    const owner = await t.register();
    const stranger = await t.register();
    const id = await t.createDoc(owner.token);
    expect((await t.api(stranger.token, "GET", `/api/docs/${id}`)).statusCode).toBe(404);
  });

  it("share links add members with the right role, never downgrading", async () => {
    const owner = await t.register();
    const friend = await t.register("Friend");
    const id = await t.createDoc(owner.token);

    const viewLink = (await t.api(owner.token, "POST", `/api/docs/${id}/share-links`, { role: "viewer" })).json();
    const editLink = (await t.api(owner.token, "POST", `/api/docs/${id}/share-links`, { role: "editor" })).json();

    const asViewer = await t.api(friend.token, "POST", `/api/share/${viewLink.token}/accept`);
    expect(asViewer.json()).toEqual({ docId: id, role: "viewer" });

    const asEditor = await t.api(friend.token, "POST", `/api/share/${editLink.token}/accept`);
    expect(asEditor.json().role).toBe("editor");

    const again = await t.api(friend.token, "POST", `/api/share/${viewLink.token}/accept`);
    expect(again.json().role).toBe("editor");

    const members = (await t.api(owner.token, "GET", `/api/docs/${id}/members`)).json();
    expect(members.map((m: { role: string }) => m.role)).toEqual(["owner", "editor"]);
  });

  it("only the owner manages members, links and deletion", async () => {
    const owner = await t.register();
    const editor = await t.register();
    const id = await t.createDoc(owner.token);
    const link = (await t.api(owner.token, "POST", `/api/docs/${id}/share-links`, { role: "editor" })).json();
    await t.api(editor.token, "POST", `/api/share/${link.token}/accept`);

    expect((await t.api(editor.token, "GET", `/api/docs/${id}/share-links`)).statusCode).toBe(403);
    expect((await t.api(editor.token, "DELETE", `/api/docs/${id}`)).statusCode).toBe(403);
    expect(
      (await t.api(editor.token, "PATCH", `/api/docs/${id}/members/${owner.userId}`, { role: "viewer" })).statusCode,
    ).toBe(403);

    // Owner downgrades, then removes the editor
    expect(
      (await t.api(owner.token, "PATCH", `/api/docs/${id}/members/${editor.userId}`, { role: "viewer" })).statusCode,
    ).toBe(204);
    expect((await t.api(editor.token, "GET", `/api/docs/${id}`)).json().role).toBe("viewer");
    expect((await t.api(owner.token, "DELETE", `/api/docs/${id}/members/${editor.userId}`)).statusCode).toBe(204);
    expect((await t.api(editor.token, "GET", `/api/docs/${id}`)).statusCode).toBe(404);

    // Revoked links stop working
    await t.api(owner.token, "DELETE", `/api/docs/${id}/share-links/${link.token}`);
    expect((await t.api(editor.token, "POST", `/api/share/${link.token}/accept`)).statusCode).toBe(404);

    expect((await t.api(owner.token, "DELETE", `/api/docs/${id}`)).statusCode).toBe(204);
    expect((await t.api(owner.token, "GET", `/api/docs/${id}`)).statusCode).toBe(404);
  });

  it("a member can leave, the owner cannot", async () => {
    const owner = await t.register();
    const member = await t.register();
    const id = await t.createDoc(owner.token);
    const link = (await t.api(owner.token, "POST", `/api/docs/${id}/share-links`, { role: "viewer" })).json();
    await t.api(member.token, "POST", `/api/share/${link.token}/accept`);
    expect((await t.api(member.token, "DELETE", `/api/docs/${id}/members/${member.userId}`)).statusCode).toBe(204);
    expect((await t.api(owner.token, "DELETE", `/api/docs/${id}/members/${owner.userId}`)).statusCode).toBe(400);
  });
});
