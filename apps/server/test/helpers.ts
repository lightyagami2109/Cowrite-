import * as Y from "yjs";
import WebSocket from "ws";
import { WebsocketProvider } from "y-websocket";
import { parseEnv } from "../src/config/env.js";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;

/** A full server on a random port with a throwaway in-memory database. */
export async function startTestApp(overrides: Record<string, string> = {}) {
  const env = parseEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    BCRYPT_ROUNDS: "4",
    DOC_IDLE_MS: "50",
    AUTH_RATE_LIMIT: "1000",
    ...overrides,
  });
  // TEST_DATABASE_URL = run against a real Postgres (same driver as Neon), else in-memory PGlite.
  const url = process.env.TEST_DATABASE_URL;
  if (url) await resetDatabase(url);
  const dbHandle = await createDb({ url, pgliteDir: "memory://" });
  const built = await buildApp(env, { dbHandle });
  await built.app.listen({ port: 0, host: "127.0.0.1" });
  const addr = built.app.server.address();
  if (!addr || typeof addr === "string") throw new Error("no address");
  const host = `127.0.0.1:${addr.port}`;

  let counter = 0;

  /** Registers a user and returns their access token + refresh cookie. */
  async function register(name = `User ${++counter}`) {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `user${counter}-${Date.now()}@example.com`, name, password: "password123" },
    });
    if (res.statusCode !== 201) throw new Error(`register failed: ${res.body}`);
    const body = res.json() as { accessToken: string; user: { id: string } };
    const cookie = res.cookies.find((c) => c.name === "cowrite_rt")!;
    return { token: body.accessToken, userId: body.user.id, refreshCookie: cookie.value };
  }

  async function api(token: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) {
    return built.app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
  }

  async function createDoc(token: string) {
    const res = await api(token, "POST", "/api/docs");
    return (res.json() as { id: string }).id;
  }

  function connect(docId: string, token: string) {
    const doc = new Y.Doc();
    const provider = new WebsocketProvider(`ws://${host}/collab`, docId, doc, {
      WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
      disableBc: true,
      params: { token },
    });
    return { doc, provider };
  }

  async function close() {
    await built.app.close();
    await dbHandle.close();
  }

  return { ...built, db: dbHandle.db, host, register, api, createDoc, connect, close };
}

/** Wipes the test database so each test file starts clean. */
async function resetDatabase(url: string) {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  await sql.unsafe("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await sql.end();
}

export function waitFor(check: () => boolean, ms = 3000) {
  return new Promise<void>((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (check()) return resolve();
      if (Date.now() - start > ms) return reject(new Error("timed out"));
      setTimeout(tick, 10);
    };
    tick();
  });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
