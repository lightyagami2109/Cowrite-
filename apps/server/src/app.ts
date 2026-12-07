import Fastify, { type FastifyError } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { CSRF_HEADER, type Health } from "@cowrite/shared";
import { allowedOrigins, isProduction, type Env } from "./config/env.js";
import { createDb, type DbHandle } from "./db/client.js";
import { AuthService } from "./auth/service.js";
import { AccessTokens } from "./auth/tokens.js";
import { makeRequireAuth } from "./auth/plugin.js";
import { DocsService, pruneExpiredTokens } from "./docs/service.js";
import { DocManager } from "./collab/doc-manager.js";
import { attachCollabServer } from "./collab/ws-server.js";
import { HttpError } from "./lib/errors.js";
import { authRoutes } from "./routes/auth.js";
import { docRoutes } from "./routes/docs.js";
import { imageRoutes } from "./routes/images.js";
import { ImagesService } from "./docs/images.js";

const DAY_MS = 86_400_000;

/** Share-link tokens are like passwords: keep them out of the logs. */
export function redactUrl(url: string): string {
  return url.replace(/(\/api\/share\/)[^/?#]+/, "$1[redacted]").replace(/([?&]token=)[^&#]+/, "$1[redacted]");
}

export async function buildApp(env: Env, opts: { dbHandle?: DbHandle } = {}) {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      serializers: {
        req: (req) => ({ method: req.method, url: redactUrl(req.url), remoteAddress: req.ip }),
      },
    },
    // A number means "trust that many proxy hops" (e.g. 2 for Vercel -> Render).
    trustProxy:
      typeof env.TRUST_PROXY === "number"
        ? ((hops: number) => (_address: string, hop: number) => hop < hops)(env.TRUST_PROXY)
        : env.TRUST_PROXY,
    bodyLimit: 64 * 1024,
  });
  const origins = allowedOrigins(env);

  const dbHandle = opts.dbHandle ?? (await createDb({ url: env.DATABASE_URL, pgliteDir: env.PGLITE_DIR }));
  app.log.info({ database: dbHandle.kind }, "database ready");
  if (dbHandle.kind === "pglite" && env.NODE_ENV === "development") {
    app.log.warn(
      "Using the local PGlite database (about 300-500 MB of RAM). " +
        "Set DATABASE_URL in apps/server/.env to a free Neon database to use far less memory.",
    );
  }

  await app.register(cors, {
    origin: origins,
    credentials: true,
    allowedHeaders: ["content-type", "authorization", CSRF_HEADER],
    methods: ["GET", "POST", "PATCH", "DELETE"],
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  const tokens = new AccessTokens(env.JWT_SECRET, env.ACCESS_TOKEN_TTL_SEC);
  const auth = new AuthService(dbHandle.db, tokens, {
    bcryptRounds: env.BCRYPT_ROUNDS,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });
  const docs = new DocsService(dbHandle.db, {
    autoVersionMs: env.AUTO_VERSION_MS,
    maxAutoVersions: env.MAX_AUTO_VERSIONS,
  });
  const images = new ImagesService(dbHandle.db, env.MAX_IMAGES_PER_DOC);
  const manager = new DocManager(docs, env.DOC_IDLE_MS, app.log);
  const requireAuth = makeRequireAuth(tokens);
  const startedAt = Date.now();

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ err }, "request failed");
      return reply.code(500).send({ error: "internal", message: "Something went wrong" });
    }
    const code = status === 429 ? "rate_limited" : (err.code ?? "error");
    return reply.code(status).send({ error: code, message: err.message });
  });

  // Safe defaults for every API response: no MIME sniffing, no caching of tokens or private data.
  app.addHook("onSend", async (_req, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
  });

  app.setNotFoundHandler((_req, reply) => {
    reply.code(404).send({ error: "not_found", message: "Route not found" });
  });

  app.get("/api/health", async (): Promise<Health> => ({
    status: "ok",
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    ...manager.stats(),
  }));

  await app.register(authRoutes, {
    auth,
    requireAuth,
    secureCookies: isProduction(env),
    rateLimitPerMinute: env.AUTH_RATE_LIMIT,
    onProfileUpdated: (user) => manager.updateIdentity(user.id, { id: user.id, name: user.name, color: user.color }),
  });
  await app.register(docRoutes, { docs, images, manager, requireAuth, maxImageBytes: env.MAX_IMAGE_BYTES });
  await app.register(imageRoutes, { images });

  const collab = attachCollabServer(app.server, {
    manager,
    log: app.log,
    maxMessageBytes: env.MAX_MESSAGE_BYTES,
    allowedOrigins: origins,
    authorize: async (docId, token) => {
      const claims = await tokens.verify(token);
      if (!claims) return { ok: false, reason: "unauthorized" };
      const access = await docs.getAccess(docId, claims.userId);
      if (!access) return { ok: false, reason: "not_found" };
      return { ok: true, role: access.role, identity: access.identity };
    },
  });

  // Housekeeping: delete expired refresh tokens once a day.
  const prune = () => pruneExpiredTokens(dbHandle.db).catch((err) => app.log.warn({ err }, "token prune failed"));
  void prune();
  const pruneTimer = setInterval(prune, DAY_MS);
  pruneTimer.unref();

  // Shutdown order: close WebSockets first (otherwise the HTTP server waits for them forever),
  // then save every document with unsaved changes, then close the database.
  app.addHook("preClose", async () => {
    clearInterval(pruneTimer);
    await collab.close();
  });
  app.addHook("onClose", async () => {
    await manager.closeAll();
    if (!opts.dbHandle) await dbHandle.close();
  });

  return { app, manager, docs, auth };
}
