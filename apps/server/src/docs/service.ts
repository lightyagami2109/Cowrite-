import { and, asc, desc, eq, isNull, lt, ne, notInArray } from "drizzle-orm";
import {
  ROLE_RANK,
  type DocDetail,
  type DocSummary,
  type Member,
  type Role,
  type ShareLink,
  type ShareRole,
  type Version,
} from "@cowrite/shared";
import type { Db } from "../db/client.js";
import { documentMembers, documents, documentVersions, refreshTokens, shareLinks, users } from "../db/schema.js";
import { randomId } from "../auth/tokens.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import type { Persistence } from "../collab/persistence.js";

type Options = { autoVersionMs: number; maxAutoVersions: number };

/** Everything about documents that lives in Postgres. */
export class DocsService implements Persistence {
  constructor(
    private readonly db: Db,
    private readonly opts: Options,
  ) {}

  /* ---------------- access ---------------- */

  /** Role plus the user's display name and colour, in one query (used when a WebSocket connects). */
  async getAccess(docId: string, userId: string) {
    const [row] = await this.db
      .select({ role: documentMembers.role, name: users.name, color: users.color })
      .from(documentMembers)
      .innerJoin(users, eq(users.id, documentMembers.userId))
      .where(and(eq(documentMembers.docId, docId), eq(documentMembers.userId, userId)))
      .limit(1);
    return row ? { role: row.role, identity: { id: userId, name: row.name, color: row.color } } : null;
  }

  async getRole(docId: string, userId: string): Promise<Role | null> {
    const [row] = await this.db
      .select({ role: documentMembers.role })
      .from(documentMembers)
      .where(and(eq(documentMembers.docId, docId), eq(documentMembers.userId, userId)))
      .limit(1);
    return row?.role ?? null;
  }

  /** Throws 404 if the user is not a member (we do not reveal that the doc exists). */
  async requireRole(docId: string, userId: string, minimum: Role): Promise<Role> {
    const role = await this.getRole(docId, userId);
    if (!role) throw notFound("Document not found");
    if (ROLE_RANK[role] < ROLE_RANK[minimum]) throw forbidden();
    return role;
  }

  /* ---------------- documents ---------------- */

  async create(ownerId: string): Promise<string> {
    const id = randomId(9);
    await this.db.transaction(async (tx) => {
      await tx.insert(documents).values({ id, ownerId });
      await tx.insert(documentMembers).values({ docId: id, userId: ownerId, role: "owner" });
    });
    return id;
  }

  async listForUser(userId: string): Promise<DocSummary[]> {
    const rows = await this.db
      .select({
        id: documents.id,
        title: documents.title,
        role: documentMembers.role,
        ownerName: users.name,
        updatedAt: documents.updatedAt,
      })
      .from(documentMembers)
      .innerJoin(documents, eq(documents.id, documentMembers.docId))
      .innerJoin(users, eq(users.id, documents.ownerId))
      .where(eq(documentMembers.userId, userId))
      .orderBy(desc(documents.updatedAt))
      .limit(200);
    return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
  }

  async getDetail(docId: string, userId: string): Promise<DocDetail> {
    const [row] = await this.db
      .select({
        id: documents.id,
        title: documents.title,
        role: documentMembers.role,
        ownerId: documents.ownerId,
        ownerName: users.name,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documentMembers)
      .innerJoin(documents, eq(documents.id, documentMembers.docId))
      .innerJoin(users, eq(users.id, documents.ownerId))
      .where(and(eq(documentMembers.docId, docId), eq(documentMembers.userId, userId)))
      .limit(1);
    if (!row) throw notFound("Document not found");
    return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
  }

  async delete(docId: string): Promise<void> {
    await this.db.delete(documents).where(eq(documents.id, docId));
  }

  /* ---------------- Yjs state (Persistence) ---------------- */

  async load(docId: string): Promise<Uint8Array | null> {
    const [row] = await this.db
      .select({ state: documents.state })
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    return row?.state ?? null;
  }

  async save(docId: string, state: Uint8Array, title: string): Promise<void> {
    const saved = await this.db
      .update(documents)
      .set({ state, title: title.slice(0, 200), updatedAt: new Date() })
      .where(eq(documents.id, docId))
      .returning({ id: documents.id });
    // The doc was deleted meanwhile: nothing to snapshot.
    if (saved.length > 0) await this.maybeAutoVersion(docId, state, title);
  }

  /** Takes an automatic snapshot at most once every AUTO_VERSION_MS while a doc is being edited. */
  private async maybeAutoVersion(docId: string, state: Uint8Array, title: string) {
    if (this.opts.autoVersionMs === 0) return;
    const [latest] = await this.db
      .select({ createdAt: documentVersions.createdAt })
      .from(documentVersions)
      .where(eq(documentVersions.docId, docId))
      .orderBy(desc(documentVersions.createdAt))
      .limit(1);
    if (latest && Date.now() - latest.createdAt.getTime() < this.opts.autoVersionMs) return;
    await this.db.insert(documentVersions).values({ docId, state, title });
    await this.pruneAutoVersions(docId);
  }

  private async pruneAutoVersions(docId: string) {
    const keep = await this.db
      .select({ id: documentVersions.id })
      .from(documentVersions)
      .where(and(eq(documentVersions.docId, docId), isNull(documentVersions.label)))
      .orderBy(desc(documentVersions.createdAt))
      .limit(this.opts.maxAutoVersions);
    if (keep.length < this.opts.maxAutoVersions) return;
    await this.db.delete(documentVersions).where(
      and(
        eq(documentVersions.docId, docId),
        isNull(documentVersions.label),
        notInArray(
          documentVersions.id,
          keep.map((k) => k.id),
        ),
      ),
    );
  }

  /* ---------------- members ---------------- */

  async listMembers(docId: string): Promise<Member[]> {
    const rows = await this.db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        color: users.color,
        role: documentMembers.role,
      })
      .from(documentMembers)
      .innerJoin(users, eq(users.id, documentMembers.userId))
      .where(eq(documentMembers.docId, docId))
      .orderBy(asc(documentMembers.createdAt));
    return rows;
  }

  async setMemberRole(docId: string, userId: string, role: ShareRole): Promise<void> {
    const updated = await this.db
      .update(documentMembers)
      .set({ role })
      .where(
        and(
          eq(documentMembers.docId, docId),
          eq(documentMembers.userId, userId),
          ne(documentMembers.role, "owner"),
        ),
      )
      .returning({ userId: documentMembers.userId });
    if (updated.length === 0) throw notFound("Member not found");
  }

  async removeMember(docId: string, userId: string): Promise<void> {
    const removed = await this.db
      .delete(documentMembers)
      .where(
        and(
          eq(documentMembers.docId, docId),
          eq(documentMembers.userId, userId),
          ne(documentMembers.role, "owner"),
        ),
      )
      .returning({ userId: documentMembers.userId });
    if (removed.length === 0) throw badRequest("The owner cannot be removed");
  }

  /* ---------------- share links ---------------- */

  async createShareLink(docId: string, role: ShareRole, createdBy: string): Promise<ShareLink> {
    const token = randomId(18);
    const [row] = await this.db
      .insert(shareLinks)
      .values({ token, docId, role, createdBy })
      .returning();
    return { token: row!.token, role: row!.role, createdAt: row!.createdAt.toISOString() };
  }

  async listShareLinks(docId: string): Promise<ShareLink[]> {
    const rows = await this.db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.docId, docId))
      .orderBy(desc(shareLinks.createdAt));
    return rows.map((r) => ({ token: r.token, role: r.role, createdAt: r.createdAt.toISOString() }));
  }

  async revokeShareLink(docId: string, token: string): Promise<void> {
    await this.db.delete(shareLinks).where(and(eq(shareLinks.docId, docId), eq(shareLinks.token, token)));
  }

  /** The user's role before accepting a link (null = not a member yet). */
  async acceptShareLinkPreview(token: string, userId: string): Promise<Role | null> {
    const [link] = await this.db.select({ docId: shareLinks.docId }).from(shareLinks).where(eq(shareLinks.token, token)).limit(1);
    return link ? this.getRole(link.docId, userId) : null;
  }

  /** Joins the doc through a link. Never lowers an existing role. */
  async acceptShareLink(token: string, userId: string): Promise<{ docId: string; role: Role }> {
    const [link] = await this.db.select().from(shareLinks).where(eq(shareLinks.token, token)).limit(1);
    if (!link) throw notFound("This link is invalid or was turned off");

    const current = await this.getRole(link.docId, userId);
    if (current && ROLE_RANK[current] >= ROLE_RANK[link.role]) {
      return { docId: link.docId, role: current };
    }
    await this.db
      .insert(documentMembers)
      .values({ docId: link.docId, userId, role: link.role })
      .onConflictDoUpdate({
        target: [documentMembers.docId, documentMembers.userId],
        set: { role: link.role },
      });
    return { docId: link.docId, role: link.role };
  }

  /* ---------------- versions ---------------- */

  async listVersions(docId: string): Promise<Version[]> {
    const rows = await this.db
      .select({
        id: documentVersions.id,
        title: documentVersions.title,
        label: documentVersions.label,
        createdAt: documentVersions.createdAt,
        createdByName: users.name,
      })
      .from(documentVersions)
      .leftJoin(users, eq(users.id, documentVersions.createdBy))
      .where(eq(documentVersions.docId, docId))
      .orderBy(desc(documentVersions.createdAt))
      .limit(100);
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async createVersion(
    docId: string,
    state: Uint8Array,
    title: string,
    label: string | null,
    createdBy: string | null,
  ): Promise<Version> {
    const [row] = await this.db
      .insert(documentVersions)
      .values({ docId, state, title, label, createdBy })
      .returning();
    const name = createdBy
      ? ((await this.db.select({ name: users.name }).from(users).where(eq(users.id, createdBy)))[0]?.name ?? null)
      : null;
    return {
      id: row!.id,
      title: row!.title,
      label: row!.label,
      createdAt: row!.createdAt.toISOString(),
      createdByName: name,
    };
  }

  async getVersionState(docId: string, versionId: string): Promise<Uint8Array> {
    const [row] = await this.db
      .select({ state: documentVersions.state })
      .from(documentVersions)
      .where(and(eq(documentVersions.docId, docId), eq(documentVersions.id, versionId)))
      .limit(1);
    if (!row) throw notFound("Version not found");
    return row.state;
  }
}

/** Deletes expired refresh tokens (run once a day). */
export async function pruneExpiredTokens(db: Db) {
  await db.delete(refreshTokens).where(lt(refreshTokens.expiresAt, new Date()));
}
