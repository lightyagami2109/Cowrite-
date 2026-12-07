import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import * as Y from "yjs";
import {
  CloseCode,
  createShareLinkSchema,
  createVersionSchema,
  docIdSchema,
  updateMemberSchema,
} from "@cowrite/shared";
import type { DocsService } from "../docs/service.js";
import { IMAGE_TYPES, type ImagesService } from "../docs/images.js";
import type { DocManager } from "../collab/doc-manager.js";
import { badRequest, parse } from "../lib/errors.js";

type Deps = {
  docs: DocsService;
  images: ImagesService;
  manager: DocManager;
  requireAuth: preHandlerHookHandler;
  maxImageBytes: number;
};

const idParams = z.object({ id: docIdSchema });
const memberParams = idParams.extend({ userId: z.uuid() });
const linkParams = idParams.extend({ token: z.string().min(10).max(64) });
const versionParams = idParams.extend({ versionId: z.uuid() });

export async function docRoutes(app: FastifyInstance, { docs, images, manager, requireAuth, maxImageBytes }: Deps) {
  app.addHook("preHandler", requireAuth);

  // Image uploads arrive as the raw file body (the type is re-checked from the bytes).
  app.addContentTypeParser(
    [...IMAGE_TYPES, "application/octet-stream"],
    { parseAs: "buffer", bodyLimit: maxImageBytes },
    (_req, body, done) => done(null, body),
  );

  /* ---------- documents ---------- */

  app.get("/api/docs", async (req) => docs.listForUser(req.userId));

  app.post("/api/docs", async (req, reply) => {
    reply.code(201);
    return { id: await docs.create(req.userId) };
  });

  app.get("/api/docs/:id", async (req) => {
    const { id } = parse(idParams, req.params);
    return docs.getDetail(id, req.userId);
  });

  app.delete("/api/docs/:id", async (req, reply) => {
    const { id } = parse(idParams, req.params);
    await docs.requireRole(id, req.userId, "owner");
    // Database first: from now on nobody can connect, then kick those still connected.
    await docs.delete(id);
    manager.discard(id, CloseCode.NotFound, "Document deleted");
    reply.code(204);
  });

  /* ---------- members ---------- */

  app.get("/api/docs/:id/members", async (req) => {
    const { id } = parse(idParams, req.params);
    await docs.requireRole(id, req.userId, "viewer");
    return docs.listMembers(id);
  });

  app.patch("/api/docs/:id/members/:userId", async (req, reply) => {
    const { id, userId } = parse(memberParams, req.params);
    const { role } = parse(updateMemberSchema, req.body);
    await docs.requireRole(id, req.userId, "owner");
    await docs.setMemberRole(id, userId, role);
    // Reconnect them so the server applies the new permissions.
    manager.disconnectUser(id, userId, CloseCode.RoleChanged, "Role changed");
    reply.code(204);
  });

  app.delete("/api/docs/:id/members/:userId", async (req, reply) => {
    const { id, userId } = parse(memberParams, req.params);
    const myRole = await docs.requireRole(id, req.userId, "viewer");
    const leavingSelf = userId === req.userId;
    if (!leavingSelf && myRole !== "owner") await docs.requireRole(id, req.userId, "owner");
    if (leavingSelf && myRole === "owner") throw badRequest("The owner cannot leave. Delete the document instead.");
    await docs.removeMember(id, userId);
    manager.disconnectUser(id, userId, CloseCode.Forbidden, "Access removed");
    reply.code(204);
  });

  /* ---------- share links ---------- */

  app.get("/api/docs/:id/share-links", async (req) => {
    const { id } = parse(idParams, req.params);
    await docs.requireRole(id, req.userId, "owner");
    return docs.listShareLinks(id);
  });

  app.post("/api/docs/:id/share-links", async (req, reply) => {
    const { id } = parse(idParams, req.params);
    const { role } = parse(createShareLinkSchema, req.body);
    await docs.requireRole(id, req.userId, "owner");
    reply.code(201);
    return docs.createShareLink(id, role, req.userId);
  });

  app.delete("/api/docs/:id/share-links/:token", async (req, reply) => {
    const { id, token } = parse(linkParams, req.params);
    await docs.requireRole(id, req.userId, "owner");
    await docs.revokeShareLink(id, token);
    reply.code(204);
  });

  app.post("/api/share/:token/accept", async (req) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(64) }), req.params);
    const before = await docs.acceptShareLinkPreview(token, req.userId);
    const result = await docs.acceptShareLink(token, req.userId);
    if (before && before !== result.role) {
      manager.disconnectUser(result.docId, req.userId, CloseCode.RoleChanged, "Role changed");
    }
    return result;
  });

  /* ---------- images ---------- */

  app.post(
    "/api/docs/:id/images",
    { bodyLimit: maxImageBytes, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { id } = parse(idParams, req.params);
      await docs.requireRole(id, req.userId, "editor");
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest("Send the image file as the request body");
      const imageId = await images.save(id, new Uint8Array(req.body), req.userId);
      reply.code(201);
      return { url: `/api/images/${imageId}` };
    },
  );

  /* ---------- version history ---------- */

  app.get("/api/docs/:id/versions", async (req) => {
    const { id } = parse(idParams, req.params);
    await docs.requireRole(id, req.userId, "viewer");
    return docs.listVersions(id);
  });

  app.post("/api/docs/:id/versions", async (req, reply) => {
    const { id } = parse(idParams, req.params);
    const { label } = parse(createVersionSchema, req.body ?? {});
    await docs.requireRole(id, req.userId, "editor");
    const { state, title } = await manager.withDoc(id, (shared) => ({
      state: Y.encodeStateAsUpdate(shared.doc),
      title: shared.title,
    }));
    reply.code(201);
    return docs.createVersion(id, state, title, label ?? "Saved version", req.userId);
  });

  app.get("/api/docs/:id/versions/:versionId/state", async (req, reply) => {
    const { id, versionId } = parse(versionParams, req.params);
    await docs.requireRole(id, req.userId, "viewer");
    const state = await docs.getVersionState(id, versionId);
    reply.header("cache-control", "private, max-age=3600");
    reply.type("application/octet-stream");
    return Buffer.from(state);
  });

  app.post("/api/docs/:id/versions/:versionId/restore", async (req, reply) => {
    const { id, versionId } = parse(versionParams, req.params);
    await docs.requireRole(id, req.userId, "editor");
    const target = await docs.getVersionState(id, versionId);
    await manager.withDoc(id, async (shared) => {
      // Keep a copy of the current text first, so a restore can itself be undone.
      await docs.createVersion(id, Y.encodeStateAsUpdate(shared.doc), shared.title, "Before restore", req.userId);
      shared.restore(target);
    });
    await manager.save(id);
    reply.code(204);
  });
}
