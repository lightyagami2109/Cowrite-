import { useEffect, useState } from "react";
import * as Y from "yjs";
import { EditorContent, useEditor } from "@tiptap/react";
import { History, RotateCcw } from "lucide-react";
import type { Version } from "@cowrite/shared";
import { api } from "../lib/api";
import { formatDateTime, timeAgo } from "../lib/format";
import { useAsync } from "../hooks/useAsync";
import { baseExtensions } from "../editor/extensions";
import { SidePanel } from "./SidePanel";
import { toast } from "./Toaster";
import { Button, ErrorText, Modal, Skeleton, Spinner, TextInput } from "./ui";

type Props = { docId: string; canEdit: boolean; onClose: () => void };

const versionName = (v: Version) => v.label ?? "Automatic save";

/** Version history: a timeline of snapshots, with preview and restore. */
export function HistoryPanel({ docId, canEdit, onClose }: Props) {
  const versions = useAsync(() => api.listVersions(docId), [docId]);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Version | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.createVersion(docId, label.trim() || undefined);
      setLabel("");
      await versions.reload();
      toast("Version saved");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (v: Version) => {
    const ok = window.confirm(
      `Restore "${versionName(v)}" from ${formatDateTime(v.createdAt)}?\n\nEveryone in the document sees the change. The current text is saved as a version first, so you can undo this.`,
    );
    if (!ok) return;
    try {
      await api.restoreVersion(docId, v.id);
      setPreview(null);
      await versions.reload();
      toast("Version restored");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  return (
    <SidePanel title="Version history" onClose={onClose}>
      {canEdit && (
        <form
          className="border-b border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex gap-2">
            <TextInput
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={80}
              placeholder="Name this version"
              aria-label="Version name"
              className="!h-9"
            />
            <Button type="submit" variant="primary" disabled={busy} className="!h-9">
              Save
            </Button>
          </div>
          <p className="mt-2 text-xs text-ink-3">A version is also saved automatically every 10 minutes while people edit.</p>
        </form>
      )}

      <div className="px-4 pt-2">
        <ErrorText>{error ?? versions.error?.message}</ErrorText>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {versions.loading && !versions.data ? (
          <div className="space-y-4 p-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/5" />
          </div>
        ) : versions.data?.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <History size={28} className="text-ink-3" />
            <p className="mt-3 font-medium text-ink">No versions yet</p>
            <p className="mt-1 text-[13px] text-ink-2">
              {canEdit ? "Save one now, or keep writing and one is saved for you." : "Versions appear here as people edit."}
            </p>
          </div>
        ) : (
          <ol className="relative ml-2 border-l border-line">
            {versions.data?.map((v, i) => (
              <li key={v.id} className="relative pl-4">
                <span
                  className={`absolute -left-[5px] top-3.5 h-2.5 w-2.5 rounded-full ring-4 ring-surface ${
                    i === 0 ? "bg-accent" : v.label ? "bg-ink-2" : "bg-line-strong"
                  }`}
                  aria-hidden
                />
                <button
                  type="button"
                  onClick={() => setPreview(v)}
                  className="w-full rounded-lg px-2 py-2 text-left hover:bg-raised"
                >
                  <span className={`block text-sm ${v.label ? "font-semibold text-ink" : "text-ink-2"}`}>{versionName(v)}</span>
                  <span className="block text-xs text-ink-3">
                    {formatDateTime(v.createdAt)}, {timeAgo(v.createdAt)}
                    {v.createdByName ? `, by ${v.createdByName}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>

      {preview && (
        <VersionPreview
          docId={docId}
          version={preview}
          canRestore={canEdit}
          onRestore={() => void restore(preview)}
          onClose={() => setPreview(null)}
        />
      )}
    </SidePanel>
  );
}

function VersionPreview({
  docId,
  version,
  canRestore,
  onRestore,
  onClose,
}: {
  docId: string;
  version: Version;
  canRestore: boolean;
  onRestore: () => void;
  onClose: () => void;
}) {
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const snapshot = new Y.Doc();
    api
      .getVersionState(docId, version.id)
      .then((state) => {
        if (cancelled) return;
        Y.applyUpdate(snapshot, state);
        setDoc(snapshot);
      })
      .catch((err) => setError((err as Error).message));
    return () => {
      cancelled = true;
      snapshot.destroy();
    };
  }, [docId, version.id]);

  return (
    <Modal
      title={versionName(version)}
      description={`${formatDateTime(version.createdAt)}${version.createdByName ? `, saved by ${version.createdByName}` : ""}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {canRestore && (
            <Button variant="primary" onClick={onRestore} disabled={!doc}>
              <RotateCcw size={16} />
              Restore this version
            </Button>
          )}
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      {doc ? <ReadOnlyDoc doc={doc} /> : !error && <Spinner />}
    </Modal>
  );
}

function ReadOnlyDoc({ doc }: { doc: Y.Doc }) {
  const editor = useEditor(
    {
      extensions: baseExtensions(doc),
      editable: false,
      editorProps: { attributes: { class: "cowrite-editor cowrite-editor--preview" } },
    },
    [doc],
  );
  const title = doc.getMap("meta").get("title");
  return (
    <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-line bg-paper px-8 py-7">
      <p className="doc-title mb-4 !text-[1.75rem] text-ink">{typeof title === "string" && title ? title : "Untitled"}</p>
      <EditorContent editor={editor} />
    </div>
  );
}
