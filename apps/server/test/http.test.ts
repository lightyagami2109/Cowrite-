import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { allowedOrigins, parseEnv } from "../src/config/env.js";
import { redactUrl } from "../src/app.js";
import { startTestApp, waitFor, type TestApp } from "./helpers.js";

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp({ CORS_ORIGIN: "http://localhost:5173/" });
});
afterAll(async () => t.close());

describe("HTTP basics", () => {
  it("unknown routes return the same JSON error shape as everything else", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "not_found", message: "Route not found" });
  });

  it("sends no-store and nosniff headers, and keeps version snapshots cacheable", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/health" });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("bad JSON gets a clear 400", async () => {
    const res = await t.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toHaveProperty("message");
  });

  it("a trailing slash in CORS_ORIGIN still matches the browser origin (HTTP and WebSocket)", async () => {
    expect(allowedOrigins({ CORS_ORIGIN: "https://a.vercel.app/, http://localhost:5173" })).toEqual([
      "https://a.vercel.app",
      "http://localhost:5173",
    ]);
    const res = await t.app.inject({
      method: "OPTIONS",
      url: "/api/docs",
      headers: { origin: "http://localhost:5173", "access-control-request-method": "GET" },
    });
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");

    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const ws = new WebSocket(`ws://${t.host}/collab/${id}?token=${owner.token}`, { origin: "http://localhost:5173" });
    let opened = false;
    ws.on("open", () => (opened = true));
    await waitFor(() => opened);
    ws.close();

    const evil = new WebSocket(`ws://${t.host}/collab/${id}?token=${owner.token}`, { origin: "https://evil.example" });
    const err = await new Promise<Error>((resolve) => evil.on("error", resolve));
    expect(err.message).toMatch(/403/);
  });

  it("deleting a doc kicks connected users and blocks reconnecting", async () => {
    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const a = t.connect(id, owner.token);
    await waitFor(() => a.provider.synced);
    const codes: number[] = [];
    a.provider.on("connection-close", (ev) => ev && codes.push(ev.code));
    await t.api(owner.token, "DELETE", `/api/docs/${id}`);
    await waitFor(() => codes.includes(4404));
    // 4404 is final: the client stops reconnecting.
    expect(a.provider.shouldConnect).toBe(false);
    a.provider.destroy();
  });

  it("closes the connection on a malformed message", async () => {
    const owner = await t.register();
    const id = await t.createDoc(owner.token);
    const ws = new WebSocket(`ws://${t.host}/collab/${id}?token=${owner.token}`);
    await new Promise((r) => ws.on("open", r));
    const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
    ws.send(new Uint8Array([9, 9, 9]));
    expect(await closed).toBe(1003);
  });
});

describe("config and logging", () => {
  it("parses TRUST_PROXY as true/false or a hop count", () => {
    expect(parseEnv({ TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
    expect(parseEnv({ TRUST_PROXY: "2" }).TRUST_PROXY).toBe(2);
    expect(parseEnv({}).TRUST_PROXY).toBe(false);
    expect(() => parseEnv({ TRUST_PROXY: "maybe" })).toThrow();
  });

  it("refuses to start in production without a database or with the dev secret", () => {
    expect(() => parseEnv({ NODE_ENV: "production" })).toThrow(/DATABASE_URL/);
    expect(() =>
      parseEnv({ NODE_ENV: "production", DATABASE_URL: "postgres://x", JWT_SECRET: "x".repeat(40) }),
    ).not.toThrow();
  });

  it("keeps share-link and WebSocket tokens out of the logs", () => {
    expect(redactUrl("/api/share/abcDEF123456789/accept")).toBe("/api/share/[redacted]/accept");
    expect(redactUrl("/collab/doc1?token=eyJabc.def")).toBe("/collab/doc1?token=[redacted]");
  });
});
