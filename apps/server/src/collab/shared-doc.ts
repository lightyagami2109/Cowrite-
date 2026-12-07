import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { WebSocket } from "ws";
import { MessageType, YKeys } from "@cowrite/shared";

type AwarenessChange = { added: number[]; updated: number[]; removed: number[] };

/** Who a connection belongs to, from the database (never from the client). */
export type Identity = { id: string; name: string; color: string };

export type ConnInfo = {
  userId: string;
  /** Name and colour shown on this user's cursor. The server overrides whatever the client claims. */
  identity: Identity;
  /** Viewers: their document changes are ignored by the server. */
  readOnly: boolean;
  /** Awareness client ids this socket controls (removed when it disconnects). */
  awarenessIds: Set<number>;
};

export const RESTORE_ORIGIN = Symbol("restore");

/** One browser tab uses one Yjs client id; allow a few in case Yjs regenerates it. */
const MAX_AWARENESS_IDS_PER_CONN = 4;
const MAX_AWARENESS_UPDATE_BYTES = 64 * 1024;

/**
 * One open document on the server: the Yjs doc, who is connected,
 * and their presence (cursor, name, colour).
 *
 * Speaks the y-websocket binary protocol:
 *   [varUint messageType][payload]
 *   messageType 0 = sync (step1 / step2 / update)
 *   messageType 1 = awareness update
 */
export class SharedDoc {
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  readonly conns = new Map<WebSocket, ConnInfo>();

  constructor(readonly id: string) {
    this.doc = new Y.Doc({ gc: true });
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    // The server itself has no cursor.
    this.awareness.setLocalState(null);

    this.doc.on("update", this.onDocUpdate);
    this.awareness.on("update", this.onAwarenessUpdate);
  }

  get title(): string {
    const value = this.doc.getMap(YKeys.meta).get("title");
    return typeof value === "string" ? value : "";
  }

  /** Send every document change to all other connected users. */
  private onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MessageType.Sync);
    syncProtocol.writeUpdate(encoder, update);
    this.broadcast(encoding.toUint8Array(encoder), origin);
  };

  /** Track who owns which presence state, then share the change with everyone. */
  private onAwarenessUpdate = ({ added, updated, removed }: AwarenessChange, origin: unknown): void => {
    if (origin instanceof WebSocket) {
      const info = this.conns.get(origin);
      if (info) {
        added.forEach((id) => info.awarenessIds.add(id));
        removed.forEach((id) => info.awarenessIds.delete(id));
      }
    }
    const changed = added.concat(updated, removed);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MessageType.Awareness);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
    );
    this.broadcast(encoding.toUint8Array(encoder));
  };

  addConnection(conn: WebSocket, info: Omit<ConnInfo, "awarenessIds">): void {
    this.conns.set(conn, { ...info, awarenessIds: new Set() });

    // Sync step 1: tell the new user what we have, so they send what we miss.
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MessageType.Sync);
    syncProtocol.writeSyncStep1(syncEncoder, this.doc);
    this.send(conn, encoding.toUint8Array(syncEncoder));

    // Send everyone's current presence to the new user.
    const states = this.awareness.getStates();
    if (states.size > 0) {
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, MessageType.Awareness);
      encoding.writeVarUint8Array(
        awEncoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...states.keys()]),
      );
      this.send(conn, encoding.toUint8Array(awEncoder));
    }
  }

  removeConnection(conn: WebSocket): void {
    const info = this.conns.get(conn);
    this.conns.delete(conn);
    if (info && info.awarenessIds.size > 0) {
      // Their cursor disappears for everyone else.
      awarenessProtocol.removeAwarenessStates(this.awareness, [...info.awarenessIds], null);
    }
  }

  /** Handle one binary message from a client. Throws on malformed input. */
  handleMessage(conn: WebSocket, data: Uint8Array): void {
    const info = this.conns.get(conn);
    if (!info) return;
    const decoder = decoding.createDecoder(data);
    const messageType = decoding.readVarUint(decoder);

    switch (messageType) {
      case MessageType.Sync: {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MessageType.Sync);
        const syncType = decoding.readVarUint(decoder);
        if (syncType === syncProtocol.messageYjsSyncStep1) {
          // Client asks what it is missing: always allowed.
          syncProtocol.readSyncStep1(decoder, encoder, this.doc);
        } else if (syncType === syncProtocol.messageYjsSyncStep2 || syncType === syncProtocol.messageYjsUpdate) {
          // Client sends changes: only editors may change the document.
          if (info.readOnly) break;
          syncProtocol.readUpdate(decoder, this.doc, conn);
        } else {
          throw new Error(`Unknown sync message: ${syncType}`);
        }
        if (encoding.length(encoder) > 1) this.send(conn, encoding.toUint8Array(encoder));
        break;
      }
      case MessageType.Awareness: {
        const update = decoding.readVarUint8Array(decoder);
        if (update.byteLength > MAX_AWARENESS_UPDATE_BYTES) throw new Error("Awareness update too large");
        const safe = this.sanitizeAwareness(update, conn, info);
        if (safe) awarenessProtocol.applyAwarenessUpdate(this.awareness, safe, conn);
        break;
      }
      default:
        throw new Error(`Unknown message type: ${messageType}`);
    }
  }

  /**
   * Presence comes from the client, so it is rewritten before anyone sees it:
   * - a connection may only update its own Yjs client ids (no hijacking other cursors)
   * - the name/colour/id on the cursor always come from the signed-in account
   * Returns null when nothing in the update is allowed.
   */
  private sanitizeAwareness(update: Uint8Array, conn: WebSocket, info: ConnInfo): Uint8Array | null {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const entries: { clientId: number; clock: number; state: unknown }[] = [];

    for (let i = 0; i < count; i++) {
      const clientId = decoding.readVarUint(decoder);
      const clock = decoding.readVarUint(decoder);
      const state: unknown = JSON.parse(decoding.readVarString(decoder));

      const ownedByOther = [...this.conns].some(([c, other]) => c !== conn && other.awarenessIds.has(clientId));
      const canClaim = info.awarenessIds.has(clientId) || info.awarenessIds.size < MAX_AWARENESS_IDS_PER_CONN;
      if (ownedByOther || !canClaim) continue;

      const safeState =
        state !== null && typeof state === "object" && !Array.isArray(state)
          ? { ...(state as Record<string, unknown>), user: { ...info.identity } }
          : null;
      entries.push({ clientId, clock, state: safeState });
    }
    if (entries.length === 0) return null;

    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, entries.length);
    for (const e of entries) {
      encoding.writeVarUint(encoder, e.clientId);
      encoding.writeVarUint(encoder, e.clock);
      encoding.writeVarString(encoder, JSON.stringify(e.state));
    }
    return encoding.toUint8Array(encoder);
  }

  /** The user renamed themselves or picked a new colour. */
  updateIdentity(userId: string, identity: Identity): void {
    for (const info of this.conns.values()) {
      if (info.userId === userId) info.identity = identity;
    }
  }

  /** Replace the content with a saved version. Shows up live for everyone, and can be undone. */
  restore(state: Uint8Array): void {
    const snapshot = new Y.Doc();
    try {
      Y.applyUpdate(snapshot, state);
      const source = snapshot.getXmlFragment(YKeys.content);
      const target = this.doc.getXmlFragment(YKeys.content);
      const title = snapshot.getMap(YKeys.meta).get("title");
      this.doc.transact(() => {
        target.delete(0, target.length);
        target.insert(
          0,
          source.toArray().map((node) => (node as Y.XmlElement | Y.XmlText).clone()),
        );
        this.doc.getMap(YKeys.meta).set("title", typeof title === "string" ? title : "");
      }, RESTORE_ORIGIN);
    } finally {
      snapshot.destroy();
    }
  }

  /** Close every socket of one user (access removed or role changed). */
  closeUser(userId: string, code: number, reason: string): void {
    for (const [conn, info] of this.conns) {
      if (info.userId === userId) conn.close(code, reason);
    }
  }

  closeAll(code: number, reason: string): void {
    for (const conn of this.conns.keys()) conn.close(code, reason);
  }

  /** Send to every connection except the one the change came from. */
  private broadcast(message: Uint8Array, except?: unknown): void {
    for (const conn of this.conns.keys()) {
      if (conn !== except) this.send(conn, message);
    }
  }

  private send(conn: WebSocket, message: Uint8Array): void {
    if (conn.readyState !== WebSocket.OPEN) return;
    conn.send(message, (err) => {
      if (err) conn.terminate();
    });
  }

  destroy(): void {
    this.doc.off("update", this.onDocUpdate);
    this.awareness.off("update", this.onAwarenessUpdate);
    this.awareness.destroy();
    this.doc.destroy();
  }
}
