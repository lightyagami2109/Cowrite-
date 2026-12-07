import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import {
  CSRF_HEADER,
  loginSchema,
  registerSchema,
  updateProfileSchema,
  type AuthResponse,
  type PublicUser,
} from "@cowrite/shared";
import type { AuthService, Session } from "../auth/service.js";
import { forbidden, parse, unauthorized } from "../lib/errors.js";

export const REFRESH_COOKIE = "cowrite_rt";
const COOKIE_PATH = "/api/auth";

type Deps = {
  auth: AuthService;
  requireAuth: preHandlerHookHandler;
  secureCookies: boolean;
  rateLimitPerMinute: number;
  /** Called after a name/colour change, so open documents show it on the cursor. */
  onProfileUpdated: (user: PublicUser) => void;
};

export async function authRoutes(
  app: FastifyInstance,
  { auth, requireAuth, secureCookies, rateLimitPerMinute, onProfileUpdated }: Deps,
) {
  const strict = { config: { rateLimit: { max: rateLimitPerMinute, timeWindow: "1 minute" } } };

  const sendSession = (reply: FastifyReply, session: Session): AuthResponse => {
    reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: "lax",
      path: COOKIE_PATH,
      expires: session.refreshExpiresAt,
    });
    return { accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user };
  };

  const clearCookie = (reply: FastifyReply) =>
    reply.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH, secure: secureCookies, sameSite: "lax" });

  // Cookie-based calls need a custom header, which other sites cannot send without CORS.
  const requireCsrfHeader = async (req: FastifyRequest) => {
    if (req.headers[CSRF_HEADER] !== "1") throw forbidden("Missing CSRF header");
  };

  app.post("/api/auth/register", strict, async (req, reply) => {
    const session = await auth.register(parse(registerSchema, req.body));
    reply.code(201);
    return sendSession(reply, session);
  });

  app.post("/api/auth/login", strict, async (req, reply) => {
    return sendSession(reply, await auth.login(parse(loginSchema, req.body)));
  });

  app.post(
    "/api/auth/refresh",
    { preHandler: requireCsrfHeader, config: { rateLimit: { max: rateLimitPerMinute * 3, timeWindow: "1 minute" } } },
    async (req, reply) => {
      try {
        return sendSession(reply, await auth.refresh(req.cookies[REFRESH_COOKIE]));
      } catch (err) {
        clearCookie(reply);
        throw err;
      }
    },
  );

  app.post("/api/auth/logout", { preHandler: requireCsrfHeader }, async (req, reply) => {
    await auth.logout(req.cookies[REFRESH_COOKIE]);
    clearCookie(reply);
    reply.code(204);
  });

  app.get("/api/auth/me", { preHandler: requireAuth }, async (req) => {
    const user = await auth.getUser(req.userId);
    if (!user) throw unauthorized();
    return user;
  });

  app.patch("/api/auth/me", { preHandler: requireAuth }, async (req) => {
    const user = await auth.updateProfile(req.userId, parse(updateProfileSchema, req.body));
    onProfileUpdated(user);
    return user;
  });
}
