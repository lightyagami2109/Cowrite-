import { useCallback, useEffect, useMemo, useState } from "react";
import type { Editor } from "@tiptap/react";
import { canEdit, type AwarenessUser, type DocDetail, type PublicUser } from "@cowrite/shared";
import { api } from "../lib/api";
import { linkHandler, navigate } from "../lib/router";
import { createThread, newId, useThreads } from "../lib/comments";
import { downloadFile, safeFileName, toDocx, toHtml, toMarkdown, toPlainText } from "../lib/export";
import { COMMENT_ID_RE } from "../editor/comment-mark";
import { useAsync } from "../hooks/useAsync";
import { useCollaboration } from "../hooks/useCollaboration";
import { usePresence } from "../hooks/usePresence";
import { useDocTitle } from "../hooks/useDocTitle";
import { CollaborativeEditor } from "../components/CollaborativeEditor";
import { ConnectionBadge } from "../components/ConnectionBadge";
import { PresenceAvatars } from "../components/PresenceAvatars";
import { ShareDialog } from "../components/ShareDialog";
import { HistoryPanel } from "../components/HistoryPanel";
import { CommentsPanel } from "../components/CommentsPanel";
import { OutlinePanel } from "../components/OutlinePanel";
import { toast } from "../components/Toaster";
import { UserMenu } from "../components/UserMenu";
import { Logo } from "../components/Logo";
import { MOD } from "../components/Toolbar";
import { ArrowLeft, Download, Eye, FileCode, FileText, FileType2, History, ListTree, MessageSquare, Printer } from "lucide-react";
import { Button, IconButton, Menu, MenuItem, Skeleton } from "../components/ui";

type Panel = "comments" | "history" | "outline" | null;
type CommentDraft = { quote: string; from: number; to: number };

export function DocumentPage({ docId, user }: { docId: string; user: PublicUser }) {
  const detail = useAsync(() => api.getDoc(docId), [docId]);

  if (detail.error) {
    return (
      <Unavailable
        title="Document not available"
        message="It may have been deleted, or you do not have access. Ask the owner for a share link."
      />
    );
  }
  if (!detail.data) return <DocumentSkeleton />;

  return <DocumentWorkspace doc={detail.data} user={user} onRoleChanged={() => void detail.reload()} />;
}

function DocumentWorkspace({
  doc,
  user,
  onRoleChanged,
}: {
  doc: DocDetail;
  user: PublicUser;
  onRoleChanged: () => void;
}) {
  const { session, status, synced, localReady, accessLost } = useCollaboration(doc.id, user.id, onRoleChanged);
  const peers = usePresence(session?.provider ?? null);
  const [title, setTitle] = useDocTitle(session?.doc ?? null);
  const threads = useThreads(session?.doc ?? null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [draft, setDraft] = useState<CommentDraft | null>(null);

  const editable = canEdit(doc.role);
  const awarenessUser = useMemo<AwarenessUser>(
    () => ({ id: user.id, name: user.name, color: user.color }),
    [user.id, user.name, user.color],
  );

  useEffect(() => {
    document.title = `${title || "Untitled"} · CoWrite`;
    return () => {
      document.title = "CoWrite";
    };
  }, [title]);

  /* ---------- comments ---------- */

  const startComment = useCallback(() => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    if (from === to) return;
    setDraft({ quote: editor.state.doc.textBetween(from, to, " "), from, to });
    setPanel("comments");
  }, [editor]);

  const submitDraft = (text: string) => {
    if (!editor || !session || !draft) return;
    const id = newId();
    const max = editor.state.doc.content.size;
    createThread(session.doc, id, draft.quote, user, text);
    editor
      .chain()
      .setTextSelection({ from: Math.min(draft.from, max), to: Math.min(draft.to, max) })
      .setMark("comment", { commentId: id })
      .setTextSelection(Math.min(draft.to, max))
      .run();
    setDraft(null);
    setActiveThread(id);
  };

  const selectThread = useCallback(
    (id: string) => {
      setActiveThread(id);
      setPanel("comments");
      if (!editor) return;
      let found: number | null = null;
      editor.state.doc.descendants((node, pos) => {
        if (found !== null) return false;
        if (node.isText && node.marks.some((m) => m.type.name === "comment" && m.attrs.commentId === id)) {
          found = pos;
        }
        return true;
      });
      if (found !== null) editor.chain().setTextSelection(found).scrollIntoView().run();
    },
    [editor],
  );

  const removeCommentMarks = (id: string) => {
    editor
      ?.chain()
      .command(({ tr, state }) => {
        state.doc.descendants((node, pos) => {
          if (!node.isText) return;
          for (const m of node.marks) {
            if (m.type.name === "comment" && m.attrs.commentId === id) tr.removeMark(pos, pos + node.nodeSize, m);
          }
        });
        return true;
      })
      .run();
    if (activeThread === id) setActiveThread(null);
  };

  // Highlight only open threads, and the selected one more strongly.
  const commentCss = useMemo(() => {
    const safe = (id: string) => COMMENT_ID_RE.test(id);
    const resolved = threads.filter((t) => t.resolved && safe(t.id)).map((t) => `.cowrite-editor [data-comment-id="${t.id}"]`);
    const rules = resolved.length ? `${resolved.join(",")}{background:transparent;border-bottom-color:transparent}` : "";
    const active =
      activeThread && safe(activeThread)
        ? `.cowrite-editor [data-comment-id="${activeThread}"]{background:rgb(253 224 71 / .7)}`
        : "";
    return rules + active;
  }, [threads, activeThread]);

  /* ---------- export ---------- */

  const exportAs = async (format: "docx" | "md" | "html" | "txt") => {
    if (!editor) return;
    const name = safeFileName(title);
    try {
      if (format === "docx") {
        toast("Preparing the Word file…");
        const blob = await toDocx(editor.getJSON(), title);
        downloadFile(`${name}.docx`, blob, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      } else if (format === "md") downloadFile(`${name}.md`, toMarkdown(editor.getJSON(), title), "text/markdown");
      else if (format === "html") downloadFile(`${name}.html`, toHtml(editor.getHTML(), title), "text/html");
      else downloadFile(`${name}.txt`, toPlainText(editor.getJSON(), title), "text/plain");
    } catch {
      toast("Export failed. Please try again.", "error");
    }
  };

  const openThreads = threads.filter((t) => !t.resolved).length;

  return (
    <div className="flex h-dvh flex-col">
      <style>{commentCss}</style>
      <header
        className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 sm:px-3"
        data-print-hide
      >
        <a
          href="/"
          onClick={linkHandler("/")}
          aria-label="All documents"
          data-tip="All documents"
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-ink-2 hover:bg-raised hover:text-ink"
        >
          <ArrowLeft size={18} />
          <span className="hidden md:inline-flex">
            <Logo size={24} />
          </span>
        </a>
        <span className="hidden h-5 w-px bg-line md:block" aria-hidden />
        <p className="min-w-0 flex-1 truncate px-1 text-sm font-medium text-ink" title={title || "Untitled document"}>
          {title || <span className="text-ink-3">Untitled document</span>}
        </p>
        <ConnectionBadge status={status} synced={synced} localReady={localReady} />
        <PresenceAvatars peers={peers} />
        <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden />
        <div className="relative">
          <IconButton
            label={`Comments (${openThreads} open)`}
            active={panel === "comments"}
            onClick={() => setPanel(panel === "comments" ? null : "comments")}
          >
            <MessageSquare size={18} />
          </IconButton>
          {openThreads > 0 && (
            <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-highlight-strong px-1 text-[10px] font-bold text-[#3d2f00]">
              {openThreads}
            </span>
          )}
        </div>
        <IconButton
          label="Outline"
          active={panel === "outline"}
          onClick={() => setPanel(panel === "outline" ? null : "outline")}
        >
          <ListTree size={18} />
        </IconButton>
        <IconButton
          label="Version history"
          active={panel === "history"}
          onClick={() => setPanel(panel === "history" ? null : "history")}
        >
          <History size={18} />
        </IconButton>
        <Menu
          label="Export"
          tip="Export"
          trigger={
            <span className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-2 hover:bg-raised hover:text-ink">
              <Download size={18} />
            </span>
          }
        >
          {(close) => (
            <>
              <MenuItem icon={<FileText size={16} />} hint=".docx" onClick={() => (close(), void exportAs("docx"))}>
                Word document
              </MenuItem>
              <MenuItem icon={<Printer size={16} />} hint={`${MOD}P`} onClick={() => (close(), window.print())}>
                PDF (print)
              </MenuItem>
              <MenuItem icon={<FileType2 size={16} />} hint=".md" onClick={() => (close(), void exportAs("md"))}>
                Markdown
              </MenuItem>
              <MenuItem icon={<FileCode size={16} />} hint=".html" onClick={() => (close(), void exportAs("html"))}>
                Web page
              </MenuItem>
              <MenuItem icon={<FileText size={16} />} hint=".txt" onClick={() => (close(), void exportAs("txt"))}>
                Plain text
              </MenuItem>
            </>
          )}
        </Menu>
        <Button variant="primary" onClick={() => setShareOpen(true)} className="ml-1">
          Share
        </Button>
        <span className="ml-1">
          <UserMenu user={user} />
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        {session ? (
          <CollaborativeEditor
            doc={session.doc}
            provider={session.provider}
            docId={doc.id}
            user={awarenessUser}
            editable={editable}
            title={title}
            onTitleChange={setTitle}
            titleReady={synced || localReady}
            banner={
              <div
                className="flex h-11 items-center justify-center gap-2 border-b border-line bg-surface px-4 text-[13px] text-ink-2"
                data-print-hide
              >
                <Eye size={16} className="text-ink-3" />
                <span>
                  <span className="font-semibold text-ink">View only</span>. Ask the owner for edit access to make changes.
                </span>
              </div>
            }
            onEditor={setEditor}
            onStartComment={startComment}
            onCommentClick={selectThread}
          />
        ) : (
          <div className="flex-1 bg-desk" />
        )}

        {panel === "comments" && session && (
          <CommentsPanel
            doc={session.doc}
            threads={threads}
            user={user}
            canComment={editable}
            isOwner={doc.role === "owner"}
            activeId={activeThread}
            draft={draft}
            onSubmitDraft={submitDraft}
            onCancelDraft={() => setDraft(null)}
            onSelect={selectThread}
            onDeleted={removeCommentMarks}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === "outline" && editor && <OutlinePanel editor={editor} onClose={() => setPanel(null)} />}
        {panel === "history" && <HistoryPanel docId={doc.id} canEdit={editable} onClose={() => setPanel(null)} />}
      </div>

      {shareOpen && <ShareDialog doc={doc} title={title} currentUserId={user.id} onClose={() => setShareOpen(false)} />}

      {accessLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/90 p-6" data-print-hide>
          <Unavailable
            title={accessLost === "deleted" ? "This document is no longer available" : "Your access was removed"}
            message={
              accessLost === "deleted"
                ? "It was deleted, or the owner removed your access."
                : "The owner removed you from this document. Ask them for a new link to join again."
            }
          />
        </div>
      )}
    </div>
  );
}

function Unavailable({ title, message }: { title: string; message: string }) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-raised text-ink-3">
        <Eye size={22} />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-ink">{title}</h1>
      <p className="mt-1.5 text-ink-2">{message}</p>
      <Button variant="primary" size="lg" className="mt-6" onClick={() => navigate("/")}>
        Go to your documents
      </Button>
    </main>
  );
}

/** Shown while the document's details load: the page shape, not a spinner. */
function DocumentSkeleton() {
  return (
    <div className="flex h-dvh flex-col bg-desk" aria-busy="true" aria-label="Opening document">
      <div className="flex h-14 items-center gap-3 border-b border-line bg-surface px-4">
        <Skeleton className="h-5 w-5" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="h-11 border-b border-line bg-surface" />
      <div className="mx-auto mt-10 w-full max-w-[52rem] rounded-xl bg-paper px-16 pb-16 pt-16 shadow-paper">
        <Skeleton className="h-9 w-2/3" />
        <div className="mt-8 space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      </div>
    </div>
  );
}
