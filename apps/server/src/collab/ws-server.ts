import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket, type RawData } from "ws";
import type { FastifyBaseLogger } from "fastify";
import { COLLAB_PATH, CloseCode, canEdit, docIdSchema, type Role } from "@cowrite/shared";
import { DocDeletedError, type DocManager } from "./doc-manager.js";
import type { Identity, SharedDoc } from "./shared-doc.js";

const HEARTBEAT_MS = 30_000;
/** Messages a client may send while its document is still loading. */
const MAX_QUEUED_MESSAGES = 200;

export type AuthResult =
  | { ok: true; role: Role; identity: Identity }
  | { ok: false; reason: "unauthorized" | "not_found" };

type Options = {
  manager: DocManager;
  log: FastifyBaseLogger;
  maxMessageBytes: number;
  allowedOrigins: string[];
  /** Checks the access token and the user's role on this doc. */
  authorize: (docId: string, token: string | null) => Promise<AuthResult>;
};

type LiveSocket = WebSocket & { isAlive?: boolean };

const STATUS_TEXT = {
  400: "Bad Request",
  403: "Forbidden",
  404: "Not Found",
  503: "Service Unavailable",
} as const;

/**
 * Our own WebSocket server for real-time editing.
 * Clients connect to ws(s)://host/collab/<docId>?token=<accessToken>.
 */
export function attachCollabServer(server: Server, opts: Options) {
  const { manager, log } = opts;
  const wss = new WebSocketServer({ noServer: true, maxPayload: opts.maxMessageBytes });

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void handleUpgrade(req, socket, head).catch((err) => {
      // Usually the database is unreachable: tell the client to retry later.
      log.error({ err }, "upgrade failed");
      reject(socket, 503);
    });
  });

  async function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith(`${COLLAB_PATH}/`)) return reject(socket, 404);

    const origin = req.headers.origin;
    if (origin && !opts.allowedOrigins.includes(origin)) return reject(socket, 403);

    const parsed = docIdSchema.safeParse(safeDecode(url.pathname.slice(COLLAB_PATH.length + 1)));
    if (!parsed.success) return reject(socket, 400);
    const docId = parsed.data;

    const auth = await opts.authorize(docId, url.searchParams.get("token"));

    wss.handleUpgrade(req, socket, head, (ws) => {
      // Auth failures are sent as close codes (not HTTP errors) so the browser
      // can tell "token expired, retry" apart from "no access, stop".
      if (!auth.ok) {
        const code = auth.reason === "unauthorized" ? CloseCode.Unauthorized : CloseCode.NotFound;
        ws.close(code, auth.reason);
        return;
      }
      void onConnection(ws, docId, auth.identity, auth.role);
    });
  }

  async function onConnection(ws: LiveSocket, docId: string, identity: Identity, role: Role) {
    ws.binaryType = "nodebuffer";
    ws.isAlive = true;
    ws.on("pong", () => (ws.isAlive = true));

    // Messages can arrive while the doc is still loading: queue them.
    const queue: Uint8Array[] = [];
    let closed = false;
    const onRaw = (raw: RawData) => {
      if (queue.length >= MAX_QUEUED_MESSAGES) {
        ws.close(1008, "Too many messages");
        return;
      }
      queue.push(toUint8Array(raw));
    };
    ws.on("message", onRaw);
    ws.on("close", () => (closed = true));

    let shared: SharedDoc;
    try {
      shared = await manager.open(docId);
    } catch (err) {
      if (err instanceof DocDeletedError) {
        ws.close(CloseCode.NotFound, "Document deleted");
        return;
      }
      log.error({ err, docId }, "failed to open doc");
      ws.close(1011, "Could not open document");
      return;
    }
    if (closed) {
      manager.release(docId);
      return;
    }

    const handle = (data: Uint8Array) => {
      try {
        shared.handleMessage(ws, data);
      } catch (err) {
        log.warn({ err, docId }, "bad message, closing connection");
        ws.close(CloseCode.InvalidMessage, "Invalid message");
      }
    };

    shared.addConnection(ws, { userId: identity.id, identity, readOnly: !canEdit(role) });
    ws.off("message", onRaw);
    ws.on("message", (raw: RawData) => handle(toUint8Array(raw)));
    for (const data of queue.splice(0)) handle(data);

    ws.on("close", () => {
      shared.removeConnection(ws);
      manager.release(docId);
    });
  }

  // Drop connections that stopped answering pings (closed laptops, lost Wi-Fi).
  const heartbeat = setInterval(() => {
    for (const client of wss.clients as Set<LiveSocket>) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        for (const client of wss.clients) client.close(1001, "Server shutting down");
        // Clients that do not answer the close handshake are cut off after 2 s.
        const force = setTimeout(() => {
          for (const client of wss.clients) client.terminate();
        }, 2_000);
        force.unref();
        wss.close(() => {
          clearTimeout(force);
          resolve();
        });
      }),
  };
}

function reject(socket: Duplex, status: keyof typeof STATUS_TEXT) {
  if (socket.destroyed) return;
  socket.write(`HTTP/1.1 ${status} ${STATUS_TEXT[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

function toUint8Array(raw: RawData): Uint8Array {
  if (Array.isArray(raw)) return new Uint8Array(Buffer.concat(raw));
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
}
