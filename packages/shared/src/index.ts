import { z } from "zod";

/* ------------------------------------------------------------------ */
/* WebSocket protocol                                                  */
/* ------------------------------------------------------------------ */

/**
 * Every binary message on the collaboration socket starts with one of these.
 * They match the y-websocket protocol, so the standard browser client can
 * talk to our own server.
 */
export const MessageType = {
  Sync: 0,
  Awareness: 1,
} as const;
export type MessageType = (typeof MessageType)[keyof typeof MessageType];

/** Path prefix for the collaboration WebSocket: /collab/<docId>?token=<accessToken> */
export const COLLAB_PATH = "/collab";

/**
 * Close codes the server uses after the socket is open.
 * The y-websocket client stops reconnecting for codes 4400-4499 (terminal),
 * and reconnects for anything else.
 */
export const CloseCode = {
  InvalidMessage: 1003,
  /** Token missing or expired: the client refreshes it and reconnects. */
  Unauthorized: 4001,
  Forbidden: 4403,
  NotFound: 4404,
  /** Your role changed: the client reconnects and gets the new permissions. */
  RoleChanged: 4000,
} as const;

/** Header the browser must send on cookie-based auth calls (blocks cross-site form posts). */
export const CSRF_HEADER = "x-cowrite-csrf";

/* ------------------------------------------------------------------ */
/* Basic values                                                        */
/* ------------------------------------------------------------------ */

/** Document ids: 3-64 chars, letters, digits, - and _ only. */
export const docIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{3,64}$/, "Invalid document id");
export type DocId = z.infer<typeof docIdSchema>;

export const roleSchema = z.enum(["owner", "editor", "viewer"]);
export type Role = z.infer<typeof roleSchema>;

/** Roles you can hand out to others (only one owner per doc). */
export const shareRoleSchema = z.enum(["editor", "viewer"]);
export type ShareRole = z.infer<typeof shareRoleSchema>;

export const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };
export const canEdit = (role: Role) => ROLE_RANK[role] >= ROLE_RANK.editor;

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Invalid colour");
export const nameSchema = z.string().trim().min(1, "Name is required").max(40);
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Invalid email"));
/** UTF-8 byte length (works in Node and browsers without TextEncoder typings). */
function utf8Length(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  // bcrypt only reads the first 72 bytes; longer passwords would be silently cut.
  .refine((p) => utf8Length(p) <= 72, "Password is too long (72 bytes at most)");

/* ------------------------------------------------------------------ */
/* Presence                                                            */
/* ------------------------------------------------------------------ */

/** What each user shares about themselves through Yjs Awareness. */
export const awarenessUserSchema = z.object({
  id: z.string().max(64).optional(),
  name: z.string().min(1).max(40),
  color: colorSchema,
});
export type AwarenessUser = z.infer<typeof awarenessUserSchema>;

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export const registerSchema = z.object({
  email: emailSchema,
  name: nameSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const updateProfileSchema = z
  .object({ name: nameSchema.optional(), color: colorSchema.optional() })
  .refine((v) => v.name !== undefined || v.color !== undefined, "Nothing to update");
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const publicUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  color: colorSchema,
});
export type PublicUser = z.infer<typeof publicUserSchema>;

export const authResponseSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number(),
  user: publicUserSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

export const docSummarySchema = z.object({
  id: docIdSchema,
  title: z.string(),
  role: roleSchema,
  ownerName: z.string(),
  updatedAt: z.string(),
});
export type DocSummary = z.infer<typeof docSummarySchema>;

export const docDetailSchema = docSummarySchema.extend({
  ownerId: z.string(),
  createdAt: z.string(),
});
export type DocDetail = z.infer<typeof docDetailSchema>;

export const createDocResponseSchema = z.object({ id: docIdSchema });
export type CreateDocResponse = z.infer<typeof createDocResponseSchema>;

export const memberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  color: colorSchema,
  role: roleSchema,
});
export type Member = z.infer<typeof memberSchema>;

export const updateMemberSchema = z.object({ role: shareRoleSchema });

export const shareLinkSchema = z.object({
  token: z.string(),
  role: shareRoleSchema,
  createdAt: z.string(),
});
export type ShareLink = z.infer<typeof shareLinkSchema>;

export const createShareLinkSchema = z.object({ role: shareRoleSchema });

export const acceptShareResponseSchema = z.object({ docId: docIdSchema, role: roleSchema });
export type AcceptShareResponse = z.infer<typeof acceptShareResponseSchema>;

/* ------------------------------------------------------------------ */
/* Version history                                                     */
/* ------------------------------------------------------------------ */

export const versionSchema = z.object({
  id: z.string(),
  title: z.string(),
  label: z.string().nullable(),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
});
export type Version = z.infer<typeof versionSchema>;

export const createVersionSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
});

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export const healthSchema = z.object({
  status: z.literal("ok"),
  uptimeSeconds: z.number(),
  openDocs: z.number(),
  connections: z.number(),
});
export type Health = z.infer<typeof healthSchema>;

/** Error body returned by every failed API call. */
export const apiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Names of the Yjs shared types inside each document. */
export const YKeys = {
  content: "content",
  meta: "meta",
  comments: "comments",
} as const;
