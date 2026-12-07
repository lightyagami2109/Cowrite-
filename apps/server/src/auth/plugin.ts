import type { FastifyReply, FastifyRequest } from "fastify";
import { unauthorized } from "../lib/errors.js";
import type { AccessTokens } from "./tokens.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by requireAuth. */
    userId: string;
  }
}

/** preHandler that reads `Authorization: Bearer <jwt>` and sets req.userId. */
export function makeRequireAuth(tokens: AccessTokens) {
  return async function requireAuth(req: FastifyRequest, _reply: FastifyReply) {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
    const claims = await tokens.verify(token);
    if (!claims) throw unauthorized();
    req.userId = claims.userId;
  };
}
