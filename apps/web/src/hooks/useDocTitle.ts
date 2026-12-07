import { useCallback, useEffect, useState } from "react";
import type * as Y from "yjs";

const MAX_TITLE = 120;

/** The title lives in the shared Yjs doc, so renames show up for everyone. */
export function useDocTitle(doc: Y.Doc | null) {
  const [title, setTitleState] = useState("");

  useEffect(() => {
    if (!doc) return;
    const meta = doc.getMap<string>("meta");
    const update = () => setTitleState(meta.get("title") ?? "");
    update();
    meta.observe(update);
    return () => meta.unobserve(update);
  }, [doc]);

  const setTitle = useCallback(
    (value: string) => doc?.getMap<string>("meta").set("title", value.slice(0, MAX_TITLE)),
    [doc],
  );

  return [title, setTitle] as const;
}
