import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { IndexeddbPersistence } from "y-indexeddb";
import { CloseCode } from "@cowrite/shared";
import { COLLAB_URL } from "../lib/config";
import { ensureFreshToken, getAccessToken, onTokenChange } from "../lib/auth";
import { offlineName, rememberOfflineCopy } from "../lib/offline";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";
export type AccessLost = null | "removed" | "deleted";
export type CollabSession = { doc: Y.Doc; provider: WebsocketProvider };

/**
 * One Yjs document per page, kept in sync three ways:
 * - WebSocket to our server (live editing with others)
 * - IndexedDB in this browser (works offline, opens instantly)
 * - Awareness (cursors and who is online)
 */
export function useCollaboration(docId: string, userId: string, onRoleChanged: () => void) {
  const [session, setSession] = useState<CollabSession | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [synced, setSynced] = useState(false);
  const [localReady, setLocalReady] = useState(false);
  const [accessLost, setAccessLost] = useState<AccessLost>(null);
  const roleChanged = useRef(onRoleChanged);
  roleChanged.current = onRoleChanged;

  useEffect(() => {
    const doc = new Y.Doc();
    const name = offlineName(userId, docId);
    rememberOfflineCopy(name);
    const local = new IndexeddbPersistence(name, doc);
    local.on("synced", () => setLocalReady(true));

    const provider = new WebsocketProvider(COLLAB_URL, docId, doc, {
      params: { token: getAccessToken() ?? "" },
    });
    // New access token -> used on the next reconnect.
    const offToken = onTokenChange((token) => {
      provider.params = { token };
    });

    provider.on("status", (e) => {
      setStatus(e.status);
      if (e.status === "disconnected") void ensureFreshToken();
    });
    provider.on("sync", (isSynced) => {
      if (isSynced) setSynced(true);
    });
    provider.on("connection-close", (event) => {
      if (!event) return;
      if (event.code === CloseCode.RoleChanged) roleChanged.current();
      if (event.code === CloseCode.Unauthorized) void ensureFreshToken();
      if (event.code === CloseCode.Forbidden || event.code === CloseCode.NotFound) {
        setAccessLost(event.code === CloseCode.Forbidden ? "removed" : "deleted");
        // Do not keep a copy of a document we can no longer open.
        void local.clearData();
      }
    });

    setSession({ doc, provider });

    return () => {
      offToken();
      provider.destroy();
      void local.destroy();
      doc.destroy();
      setSession(null);
      setStatus("connecting");
      setSynced(false);
      setLocalReady(false);
      setAccessLost(null);
    };
  }, [docId, userId]);

  return { session, status, synced, localReady, accessLost };
}
