import { useEffect, useState } from "react";
import * as Y from "yjs";
import { YKeys, type PublicUser } from "@cowrite/shared";
import { COMMENT_ID_RE } from "../editor/comment-mark";

export type Reply = {
  id: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  text: string;
  createdAt: number;
};

export type Thread = {
  id: string;
  quote: string;
  resolved: boolean;
  createdAt: number;
  replies: Reply[];
};

const MAX_TEXT = 2000;

/**
 * Comment threads live in the shared Yjs doc (map "comments"), so they sync
 * live, work offline and need no extra API. Replies are a Y.Array, so two
 * people replying at once never overwrite each other.
 */
const threadsMap = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(YKeys.comments);

export const newId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

function toReply(user: PublicUser, text: string): Reply {
  return {
    id: newId(),
    authorId: user.id,
    authorName: user.name,
    authorColor: user.color,
    text: text.slice(0, MAX_TEXT),
    createdAt: Date.now(),
  };
}

export function createThread(doc: Y.Doc, id: string, quote: string, user: PublicUser, text: string) {
  doc.transact(() => {
    const thread = new Y.Map<unknown>();
    thread.set("id", id);
    thread.set("quote", quote.slice(0, 300));
    thread.set("resolved", false);
    thread.set("createdAt", Date.now());
    const replies = new Y.Array<Reply>();
    replies.push([toReply(user, text)]);
    thread.set("replies", replies);
    threadsMap(doc).set(id, thread);
  });
}

export function addReply(doc: Y.Doc, threadId: string, user: PublicUser, text: string) {
  const replies = threadsMap(doc).get(threadId)?.get("replies");
  if (replies instanceof Y.Array) replies.push([toReply(user, text)]);
}

export function setResolved(doc: Y.Doc, threadId: string, resolved: boolean) {
  threadsMap(doc).get(threadId)?.set("resolved", resolved);
}

export function deleteThread(doc: Y.Doc, threadId: string) {
  threadsMap(doc).delete(threadId);
}

/** Reads threads defensively: other clients' data is never trusted blindly. */
function readThreads(doc: Y.Doc): Thread[] {
  const list: Thread[] = [];
  threadsMap(doc).forEach((value, id) => {
    if (!(value instanceof Y.Map) || !COMMENT_ID_RE.test(id)) return;
    const replies = value.get("replies");
    const items = replies instanceof Y.Array ? (replies.toArray() as Reply[]) : [];
    list.push({
      id,
      quote: String(value.get("quote") ?? ""),
      resolved: value.get("resolved") === true,
      createdAt: Number(value.get("createdAt") ?? 0),
      replies: items.filter((r) => r && typeof r.text === "string"),
    });
  });
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

export function useThreads(doc: Y.Doc | null): Thread[] {
  const [threads, setThreads] = useState<Thread[]>([]);
  useEffect(() => {
    if (!doc) return;
    const map = threadsMap(doc);
    const update = () => setThreads(readThreads(doc));
    update();
    map.observeDeep(update);
    return () => map.unobserveDeep(update);
  }, [doc]);
  return threads;
}
