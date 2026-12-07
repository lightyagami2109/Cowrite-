import { useEffect, useState } from "react";
import type { WebsocketProvider } from "y-websocket";
import { awarenessUserSchema, type AwarenessUser } from "@cowrite/shared";

export type Peer = AwarenessUser & { clientId: number; isSelf: boolean };

/** Everyone currently in the document, read from Yjs Awareness. */
export function usePresence(provider: WebsocketProvider | null): Peer[] {
  const [peers, setPeers] = useState<Peer[]>([]);

  useEffect(() => {
    if (!provider) return;
    const { awareness } = provider;

    const update = () => {
      const list: Peer[] = [];
      const seenUsers = new Set<string>();
      awareness.getStates().forEach((state, clientId) => {
        // Never trust other clients' data: validate before showing it.
        const user = awarenessUserSchema.safeParse(state.user);
        if (!user.success) return;
        const isSelf = clientId === awareness.clientID;
        // Same person in two tabs: show them once.
        const key = user.data.id ?? `client-${clientId}`;
        if (seenUsers.has(key) && !isSelf) return;
        seenUsers.add(key);
        list.push({ ...user.data, clientId, isSelf });
      });
      list.sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
      setPeers(list);
    };

    update();
    awareness.on("change", update);
    return () => awareness.off("change", update);
  }, [provider]);

  return peers;
}
