import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { LoginInput, PublicUser, RegisterInput, UpdateProfileInput } from "@cowrite/shared";
import type { Db } from "../db/client.js";
import { refreshTokens, users } from "../db/schema.js";
import { HttpError, conflict, unauthorized } from "../lib/errors.js";
import { AccessTokens, hashToken, newRefreshToken } from "./tokens.js";

const COLORS = ["#e11d48", "#ea580c", "#ca8a04", "#16a34a", "#0891b2", "#2563eb", "#7c3aed", "#c026d3"];

export type Session = {
  user: PublicUser;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
};

type Options = { bcryptRounds: number; refreshTtlDays: number };

type RevokeReason = "rotated" | "logout" | "reuse";

/**
 * A token that was rotated this recently may be presented again without it
 * meaning theft: two tabs refreshing at the same moment, or a retried request
 * whose first response was lost. Same idea as Auth0's "reuse interval".
 */
const REUSE_GRACE_MS = 30_000;

export class AuthService {
  constructor(
    private readonly db: Db,
    readonly tokens: AccessTokens,
    private readonly opts: Options,
  ) {}

  async register(input: RegisterInput): Promise<Session> {
    const passwordHash = await bcrypt.hash(input.password, this.opts.bcryptRounds);
    const color = COLORS[Math.floor(Math.random() * COLORS.length)]!;
    const inserted = await this.db
      .insert(users)
      .values({ email: input.email, name: input.name, color, passwordHash })
      .onConflictDoNothing()
      .returning();
    const user = inserted[0];
    if (!user) throw conflict("An account with this email already exists");
    return this.startSession(toPublic(user), randomUUID());
  }

  async login(input: LoginInput): Promise<Session> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${input.email}`)
      .limit(1);
    // Telling "no account" apart from "wrong password" lets the app send new users
    // to sign-up. Login is rate limited, which limits guessing which emails exist.
    if (!user) throw new HttpError(404, "no_account", "No account with this email");
    if (!(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new HttpError(401, "wrong_password", "Wrong password");
    }
    return this.startSession(toPublic(user), randomUUID());
  }

  /**
   * Rotates the refresh token. If an old token is presented again after the
   * grace window (likely stolen), every token in that login's family is revoked.
   */
  async refresh(token: string | undefined): Promise<Session> {
    if (!token) throw unauthorized();
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashToken(token)))
      .limit(1);
    if (!row) throw unauthorized();
    if (row.expiresAt.getTime() < Date.now()) throw unauthorized("Session expired, please sign in again");

    if (row.revokedAt) {
      if (await this.isConcurrentUse(row)) return this.continueSession(row.userId, row.familyId);
      await this.revokeFamily(row.familyId, "reuse");
      throw unauthorized("Session expired, please sign in again");
    }

    // Mark used; only one concurrent refresh can win this update.
    const used = await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date(), revokedReason: "rotated" })
      .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.revokedAt)))
      .returning({ id: refreshTokens.id });
    // Lost the race to another request with the same token: that is concurrent use, not theft.
    return this.continueSession(row.userId, row.familyId, used.length === 0);
  }

  /** Rotated a moment ago, and the session was not logged out or flagged since. */
  private async isConcurrentUse(row: typeof refreshTokens.$inferSelect): Promise<boolean> {
    if (row.revokedReason !== "rotated" || !row.revokedAt) return false;
    if (Date.now() - row.revokedAt.getTime() > REUSE_GRACE_MS) return false;
    const [ended] = await this.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(and(eq(refreshTokens.familyId, row.familyId), inArray(refreshTokens.revokedReason, ["logout", "reuse"])))
      .limit(1);
    return !ended;
  }

  private async continueSession(userId: string, familyId: string, lostRace = false): Promise<Session> {
    if (lostRace) {
      const [ended] = await this.db
        .select({ id: refreshTokens.id })
        .from(refreshTokens)
        .where(and(eq(refreshTokens.familyId, familyId), inArray(refreshTokens.revokedReason, ["logout", "reuse"])))
        .limit(1);
      if (ended) throw unauthorized("Session expired, please sign in again");
    }
    const user = await this.getUser(userId);
    if (!user) throw unauthorized();
    return this.startSession(user, familyId);
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    const [row] = await this.db
      .select({ familyId: refreshTokens.familyId })
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashToken(token)))
      .limit(1);
    if (row) await this.revokeFamily(row.familyId, "logout");
  }

  async getUser(id: string): Promise<PublicUser | null> {
    const [user] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return user ? toPublic(user) : null;
  }

  async updateProfile(id: string, input: UpdateProfileInput): Promise<PublicUser> {
    const [user] = await this.db.update(users).set(input).where(eq(users.id, id)).returning();
    if (!user) throw unauthorized();
    return toPublic(user);
  }

  /** Ends a login everywhere. Already-rotated tokens get the reason too, so the grace window closes. */
  private async revokeFamily(familyId: string, reason: Exclude<RevokeReason, "rotated">) {
    const now = new Date();
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: now, revokedReason: reason })
      .where(eq(refreshTokens.familyId, familyId));
  }

  private async startSession(user: PublicUser, familyId: string): Promise<Session> {
    const refreshToken = newRefreshToken();
    const refreshExpiresAt = new Date(Date.now() + this.opts.refreshTtlDays * 86_400_000);
    await this.db.insert(refreshTokens).values({
      userId: user.id,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiresAt,
    });
    return {
      user,
      accessToken: await this.tokens.sign(user.id),
      expiresIn: this.tokens.ttlSeconds,
      refreshToken,
      refreshExpiresAt,
    };
  }
}

function toPublic(u: typeof users.$inferSelect): PublicUser {
  return { id: u.id, email: u.email, name: u.name, color: u.color };
}
