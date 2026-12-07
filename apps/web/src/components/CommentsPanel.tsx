import { useState } from "react";
import { Check, MessageSquare, RotateCcw, Trash2 } from "lucide-react";
import type * as Y from "yjs";
import type { PublicUser } from "@cowrite/shared";
import { addReply, deleteThread, setResolved, type Thread } from "../lib/comments";
import { timeAgo } from "../lib/format";
import { MOD } from "./Toolbar";
import { SidePanel } from "./SidePanel";
import { Avatar, Button, IconButton } from "./ui";

export type Draft = { quote: string };

type Props = {
  doc: Y.Doc;
  threads: Thread[];
  user: PublicUser;
  canComment: boolean;
  isOwner: boolean;
  activeId: string | null;
  draft: Draft | null;
  onSubmitDraft: (text: string) => void;
  onCancelDraft: () => void;
  onSelect: (id: string) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
};

export function CommentsPanel(props: Props) {
  const { threads, draft, canComment, onClose } = props;
  const [showResolved, setShowResolved] = useState(false);
  const open = threads.filter((t) => !t.resolved);
  const resolved = threads.filter((t) => t.resolved);
  const list = showResolved ? resolved : open;

  return (
    <SidePanel title="Comments" onClose={onClose}>
      <div className="flex gap-1 border-b border-line px-3 py-2" role="tablist" aria-label="Comment filter">
        {[
          { value: false, label: "Open", count: open.length },
          { value: true, label: "Resolved", count: resolved.length },
        ].map((tab) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            aria-selected={showResolved === tab.value}
            onClick={() => setShowResolved(tab.value)}
            className={`rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors ${
              showResolved === tab.value ? "bg-accent-soft text-accent" : "text-ink-2 hover:text-ink"
            }`}
          >
            {tab.label} <span className="opacity-70">{tab.count}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {draft && canComment && (
          <Composer
            quote={draft.quote}
            placeholder="Add a comment…"
            submitLabel="Comment"
            onSubmit={props.onSubmitDraft}
            onCancel={props.onCancelDraft}
            autoFocus
          />
        )}
        {list.length === 0 && !draft && (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <MessageSquare size={28} className="text-ink-3" />
            <p className="mt-3 font-medium text-ink">{showResolved ? "Nothing resolved yet" : "No open comments"}</p>
            {!showResolved && (
              <p className="mt-1 text-[13px] text-ink-2">
                {canComment ? `Select text and press Comment, or ${MOD}⌥M.` : "Comments from editors show up here."}
              </p>
            )}
          </div>
        )}
        {list.map((t) => (
          <ThreadCard key={t.id} thread={t} {...props} />
        ))}
      </div>
    </SidePanel>
  );
}

function ThreadCard({
  thread,
  doc,
  user,
  canComment,
  isOwner,
  activeId,
  onSelect,
  onDeleted,
}: Props & { thread: Thread }) {
  const active = activeId === thread.id;
  const author = thread.replies[0];
  const canDelete = canComment && (isOwner || author?.authorId === user.id);

  return (
    <article
      className={`rounded-xl border bg-surface p-3 transition-shadow ${
        active ? "border-highlight-strong shadow-paper" : "border-line hover:border-line-strong"
      } ${thread.resolved ? "opacity-75" : ""}`}
      onClick={() => onSelect(thread.id)}
    >
      <div className="flex items-start gap-2">
        {thread.quote && (
          <p className="line-clamp-2 flex-1 border-l-2 border-highlight-strong pl-2 font-serif text-[13px] italic text-ink-2">
            {thread.quote}
          </p>
        )}
        {canComment && (
          <div className="-mr-1 -mt-1 flex shrink-0" onClick={(e) => e.stopPropagation()}>
            <IconButton
              label={thread.resolved ? "Reopen" : "Resolve"}
              tipSide="left"
              onClick={() => setResolved(doc, thread.id, !thread.resolved)}
            >
              {thread.resolved ? <RotateCcw size={16} /> : <Check size={16} />}
            </IconButton>
            {canDelete && (
              <IconButton
                label="Delete thread"
                tipSide="left"
                className="hover:!bg-danger-soft hover:!text-danger"
                onClick={() => {
                  if (!window.confirm("Delete this comment thread?")) return;
                  deleteThread(doc, thread.id);
                  onDeleted(thread.id);
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            )}
          </div>
        )}
      </div>

      <ul className="mt-3 space-y-3">
        {thread.replies.map((r) => (
          <li key={r.id} className="flex gap-2.5">
            <Avatar name={r.authorName} color={r.authorColor} size={26} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px]">
                <span className="font-semibold text-ink">{r.authorName}</span>{" "}
                <span className="text-xs text-ink-3">{timeAgo(r.createdAt)}</span>
              </p>
              <p className="whitespace-pre-wrap break-words text-sm text-ink">{r.text}</p>
            </div>
          </li>
        ))}
      </ul>

      {canComment && active && !thread.resolved && (
        <div className="mt-3" onClick={(e) => e.stopPropagation()}>
          <Composer placeholder="Reply…" submitLabel="Reply" onSubmit={(text) => addReply(doc, thread.id, user, text)} />
        </div>
      )}
    </article>
  );
}

function Composer({
  quote,
  placeholder,
  submitLabel,
  onSubmit,
  onCancel,
  autoFocus,
}: {
  quote?: string;
  placeholder: string;
  submitLabel: string;
  onSubmit: (text: string) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
    setText("");
  };
  return (
    <div className="rounded-xl border border-line-strong bg-surface p-2.5 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/15 [&_textarea:focus-visible]:outline-none">
      {quote && (
        <p className="mb-2 line-clamp-2 border-l-2 border-highlight-strong pl-2 font-serif text-[13px] italic text-ink-2">{quote}</p>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          if (e.key === "Escape") onCancel?.();
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        rows={2}
        maxLength={2000}
        autoFocus={autoFocus}
        className="w-full resize-none bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
      />
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-[11px] text-ink-3">{MOD}Enter to send</span>
        <div className="flex gap-1">
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={submit} disabled={!text.trim()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
