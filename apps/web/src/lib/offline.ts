import { clearDocument } from "y-indexeddb";
import { readJson, writeJson } from "./storage";

const KEY = "cowrite:offline-docs";

/** IndexedDB name for one user's offline copy of one document. */
export const offlineName = (userId: string, docId: string) => `cowrite:${userId}:${docId}`;

/** Remember which offline copies exist, so logout can delete them. */
export function rememberOfflineCopy(name: string) {
  const names = new Set(readJson<string[]>(KEY, []));
  if (names.has(name)) return;
  names.add(name);
  writeJson(KEY, [...names]);
}

export async function clearOfflineCopy(name: string) {
  await clearDocument(name).catch(() => {});
  writeJson(KEY, readJson<string[]>(KEY, []).filter((n) => n !== name));
}

export async function clearOfflineCopies() {
  const names = readJson<string[]>(KEY, []);
  await Promise.all(names.map((n) => clearDocument(n).catch(() => {})));
  writeJson(KEY, []);
}
