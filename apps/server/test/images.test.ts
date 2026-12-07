import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "./helpers.js";

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp({ MAX_IMAGE_BYTES: "2000", MAX_IMAGES_PER_DOC: "3" });
});
afterAll(async () => t.close());

// A real 1x1 PNG.
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex",
);

const upload = (token: string, docId: string, body: Buffer, type = "image/png") =>
  t.app.inject({
    method: "POST",
    url: `/api/docs/${docId}/images`,
    headers: { authorization: `Bearer ${token}`, "content-type": type },
    payload: body,
  });

describe("images", () => {
  it("uploads an image and serves it with safe, cacheable headers", async () => {
    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const res = await upload(owner.token, id, PNG);
    expect(res.statusCode).toBe(201);
    const { url } = res.json();
    expect(url).toMatch(/^\/api\/images\/[0-9a-f-]{36}$/);

    const img = await t.app.inject({ method: "GET", url });
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toContain("immutable");
    expect(img.headers["content-security-policy"]).toContain("sandbox");
    expect(Buffer.compare(img.rawPayload, PNG)).toBe(0);
  });

  it("checks the real file type, not the header the browser claims", async () => {
    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload(owner.token, id, svg, "image/png")).statusCode).toBe(400);
    // Wrong content type header but a real PNG: accepted and stored as PNG.
    expect((await upload(owner.token, id, PNG, "application/octet-stream")).statusCode).toBe(201);
  });

  it("enforces size and per-document limits", async () => {
    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const big = Buffer.concat([PNG, Buffer.alloc(3000)]);
    expect((await upload(owner.token, id, big)).statusCode).toBe(413);
    for (let i = 0; i < 3; i++) expect((await upload(owner.token, id, PNG)).statusCode).toBe(201);
    expect((await upload(owner.token, id, PNG)).statusCode).toBe(409);
  });

  it("only editors can upload", async () => {
    const owner = await t.register();
    const viewer = await t.register();
    const stranger = await t.register();
    const id = await t.createDoc(owner.token);
    const link = (await t.api(owner.token, "POST", `/api/docs/${id}/share-links`, { role: "viewer" })).json();
    await t.api(viewer.token, "POST", `/api/share/${link.token}/accept`);
    expect((await upload(viewer.token, id, PNG)).statusCode).toBe(403);
    expect((await upload(stranger.token, id, PNG)).statusCode).toBe(404);
    const anon = await t.app.inject({ method: "POST", url: `/api/docs/${id}/images`, headers: { "content-type": "image/png" }, payload: PNG });
    expect(anon.statusCode).toBe(401);
  });

  it("images are deleted with their document", async () => {
    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const { url } = (await upload(owner.token, id, PNG)).json();
    await t.api(owner.token, "DELETE", `/api/docs/${id}`);
    expect((await t.app.inject({ method: "GET", url })).statusCode).toBe(404);
  });

  it("unknown or malformed image ids return 404 / 400", async () => {
    expect((await t.app.inject({ method: "GET", url: "/api/images/00000000-0000-4000-8000-000000000000" })).statusCode).toBe(404);
    expect((await t.app.inject({ method: "GET", url: "/api/images/not-a-uuid" })).statusCode).toBe(400);
  });
});
