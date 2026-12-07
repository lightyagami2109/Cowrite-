import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { refreshTokens } from "../src/db/schema.js";
import { hashToken } from "../src/auth/tokens.js";
import { startTestApp, type TestApp } from "./helpers.js";

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(async () => t.close());

const csrf = { "x-cowrite-csrf": "1" };

describe("auth", () => {
  it("registers, logs in and returns the current user", async () => {
    const reg = await t.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "Ansh@Example.com", name: "Ansh", password: "password123" },
    });
    expect(reg.statusCode).toBe(201);
    expect(reg.json().user.email).toBe("ansh@example.com");
    const cookie = reg.cookies.find((c) => c.name === "cowrite_rt");
    expect(cookie?.httpOnly).toBe(true);

    const login = await t.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "ansh@example.com", password: "password123" },
    });
    expect(login.statusCode).toBe(200);

    const me = await t.api(login.json().accessToken, "GET", "/api/auth/me");
    expect(me.json().name).toBe("Ansh");
  });

  it("rejects duplicate emails, bad passwords and bad input", async () => {
    const dup = await t.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "ANSH@example.com", name: "Other", password: "password123" },
    });
    expect(dup.statusCode).toBe(409);

    const wrong = await t.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "ansh@example.com", password: "nope-nope" },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error).toBe("wrong_password");

    const unknown = await t.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "nobody@example.com", password: "password123" },
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error).toBe("no_account");

    const short = await t.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "x@example.com", name: "X", password: "123" },
    });
    expect(short.statusCode).toBe(400);
  });

  it("rejects API calls without a valid token", async () => {
    expect((await t.app.inject({ method: "GET", url: "/api/docs" })).statusCode).toBe(401);
    expect((await t.api("not-a-jwt", "GET", "/api/docs")).statusCode).toBe(401);
  });

  const refresh = (cookie: string) =>
    t.app.inject({ method: "POST", url: "/api/auth/refresh", headers: csrf, cookies: { cowrite_rt: cookie } });
  const newCookie = (res: { cookies: { name: string; value: string }[] }) =>
    res.cookies.find((c) => c.name === "cowrite_rt")!.value;
  /** Pretend a token was rotated long ago (outside the grace window). */
  const ageToken = (cookie: string) =>
    t.db
      .update(refreshTokens)
      .set({ revokedAt: sql`now() - interval '5 minutes'` })
      .where(eq(refreshTokens.tokenHash, hashToken(cookie)));

  it("rotates refresh tokens and needs the CSRF header", async () => {
    const { refreshCookie } = await t.register();
    const noHeader = await t.app.inject({ method: "POST", url: "/api/auth/refresh", cookies: { cowrite_rt: refreshCookie } });
    expect(noHeader.statusCode).toBe(403);

    const first = await refresh(refreshCookie);
    expect(first.statusCode).toBe(200);
    expect(newCookie(first)).not.toBe(refreshCookie);
  });

  it("two tabs refreshing at the same moment both stay signed in", async () => {
    const { refreshCookie } = await t.register();
    const [a, b] = await Promise.all([refresh(refreshCookie), refresh(refreshCookie)]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    // Both new tokens keep working.
    expect((await refresh(newCookie(a))).statusCode).toBe(200);
    expect((await refresh(newCookie(b))).statusCode).toBe(200);
  });

  it("an old token used after the grace window is treated as stolen: the whole session ends", async () => {
    const { refreshCookie } = await t.register();
    const rotated = newCookie(await refresh(refreshCookie));
    await ageToken(refreshCookie);

    expect((await refresh(refreshCookie)).statusCode).toBe(401);
    // The legitimate newer token is revoked too.
    expect((await refresh(rotated)).statusCode).toBe(401);
  });

  it("a token cannot be reused after logout, even within the grace window", async () => {
    const { refreshCookie } = await t.register();
    const rotated = newCookie(await refresh(refreshCookie));
    await t.app.inject({ method: "POST", url: "/api/auth/logout", headers: csrf, cookies: { cowrite_rt: rotated } });
    expect((await refresh(refreshCookie)).statusCode).toBe(401);
    expect((await refresh(rotated)).statusCode).toBe(401);
  });

  it("rejects passwords longer than bcrypt can check (72 bytes)", async () => {
    const res = await t.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "long@example.com", name: "Long", password: "é".repeat(40) },
    });
    expect(res.statusCode).toBe(400);
  });

  it("logout revokes the refresh token", async () => {
    const { refreshCookie } = await t.register();
    const out = await t.app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: csrf,
      cookies: { cowrite_rt: refreshCookie },
    });
    expect(out.statusCode).toBe(204);
    const again = await t.app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      headers: csrf,
      cookies: { cowrite_rt: refreshCookie },
    });
    expect(again.statusCode).toBe(401);
  });

  it("updates the profile", async () => {
    const { token } = await t.register();
    const res = await t.api(token, "PATCH", "/api/auth/me", { name: "New Name", color: "#2563eb" });
    expect(res.json()).toMatchObject({ name: "New Name", color: "#2563eb" });
  });
});
