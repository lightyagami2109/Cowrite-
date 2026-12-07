import { z } from "zod";
import {
  acceptShareResponseSchema,
  createDocResponseSchema,
  docDetailSchema,
  docSummarySchema,
  memberSchema,
  shareLinkSchema,
  versionSchema,
  type ShareRole,
} from "@cowrite/shared";
import { API_URL } from "./config";
import { ensureFreshToken, refreshSession } from "./auth";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** fetch with the access token; on 401 refreshes once and retries. */
async function request(method: string, path: string, body?: unknown, retried = false): Promise<Response> {
  const token = await ensureFreshToken();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.", 0);
  }
  if (res.status === 401 && !retried && (await refreshSession())) {
    return request(method, path, body, true);
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      message = (await res.json()).message ?? message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, res.status);
  }
  return res;
}

async function json<T extends z.ZodType>(schema: T, method: string, path: string, body?: unknown) {
  const res = await request(method, path, body);
  return schema.parse(await res.json()) as z.infer<T>;
}

const send = async (method: string, path: string, body?: unknown) => {
  await request(method, path, body);
};

export const api = {
  listDocs: () => json(z.array(docSummarySchema), "GET", "/api/docs"),
  createDoc: () => json(createDocResponseSchema, "POST", "/api/docs").then((r) => r.id),
  getDoc: (id: string) => json(docDetailSchema, "GET", `/api/docs/${id}`),
  deleteDoc: (id: string) => send("DELETE", `/api/docs/${id}`),

  listMembers: (id: string) => json(z.array(memberSchema), "GET", `/api/docs/${id}/members`),
  setMemberRole: (id: string, userId: string, role: ShareRole) =>
    send("PATCH", `/api/docs/${id}/members/${userId}`, { role }),
  removeMember: (id: string, userId: string) => send("DELETE", `/api/docs/${id}/members/${userId}`),

  listShareLinks: (id: string) => json(z.array(shareLinkSchema), "GET", `/api/docs/${id}/share-links`),
  createShareLink: (id: string, role: ShareRole) =>
    json(shareLinkSchema, "POST", `/api/docs/${id}/share-links`, { role }),
  revokeShareLink: (id: string, token: string) => send("DELETE", `/api/docs/${id}/share-links/${token}`),
  acceptShareLink: (token: string) => json(acceptShareResponseSchema, "POST", `/api/share/${token}/accept`),

  listVersions: (id: string) => json(z.array(versionSchema), "GET", `/api/docs/${id}/versions`),
  createVersion: (id: string, label?: string) =>
    json(versionSchema, "POST", `/api/docs/${id}/versions`, label ? { label } : {}),
  getVersionState: async (id: string, versionId: string) => {
    const res = await request("GET", `/api/docs/${id}/versions/${versionId}/state`);
    return new Uint8Array(await res.arrayBuffer());
  },
  restoreVersion: (id: string, versionId: string) =>
    send("POST", `/api/docs/${id}/versions/${versionId}/restore`),
};

export const shareUrl = (token: string) => `${window.location.origin}/join/${token}`;

export const MAX_IMAGE_MB = 3;

/** Uploads one image file; returns the URL to put in the document. */
export async function uploadImage(docId: string, file: File, retried = false): Promise<string> {
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) throw new ApiError(`Images can be up to ${MAX_IMAGE_MB} MB`, 413);
  const token = await ensureFreshToken();
  const res = await fetch(`${API_URL}/api/docs/${docId}/images`, {
    method: "POST",
    headers: { "content-type": file.type || "application/octet-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: file,
  });
  if (res.status === 401 && !retried && (await refreshSession())) return uploadImage(docId, file, true);
  if (!res.ok) {
    let message = res.status === 413 ? `Images can be up to ${MAX_IMAGE_MB} MB` : "Could not upload the image";
    try {
      message = (await res.json()).message ?? message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, res.status);
  }
  return z.object({ url: z.string() }).parse(await res.json()).url;
}
