import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

const ISSUER = "cowrite";

export type AccessClaims = { userId: string };

/** Short-lived JWT sent as `Authorization: Bearer ...` and as the WebSocket `token` param. */
export class AccessTokens {
  private readonly key: Uint8Array;

  constructor(secret: string, readonly ttlSeconds: number) {
    this.key = new TextEncoder().encode(secret);
  }

  sign(userId: string): Promise<string> {
    return new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${this.ttlSeconds}s`)
      .sign(this.key);
  }

  /** Returns the claims, or null if the token is missing, invalid or expired. */
  async verify(token: string | undefined | null): Promise<AccessClaims | null> {
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: ISSUER, algorithms: ["HS256"] });
      return payload.sub ? { userId: payload.sub } : null;
    } catch {
      return null;
    }
  }
}

/** Refresh tokens are random strings; only their SHA-256 hash is stored. */
export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function randomId(bytes = 9): string {
  return randomBytes(bytes).toString("base64url");
}
