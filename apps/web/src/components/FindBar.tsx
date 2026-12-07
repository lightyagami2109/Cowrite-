import { useEffect, useRef, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { CaseSensitive, ChevronDown, ChevronUp, Replace, X } from "lucide-react";
import { searchKey } from "../editor/search";
import { IconButton } from "./ui";

const field =
  "h-8 min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-accent focus-visible:outline-none";

/** Find (and, for editors, replace) bar under the toolbar. Enter = next, Shift+Enter = previous. */
export function FindBar({ editor, canEdit, onClose }: { editor: Editor; canEdit: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const s = searchKey.getState(e.state);
      return { count: s?.matches.length ?? 0, current: s?.current ?? 0 };
    },
  });

  useEffect(() => {
    // Start with the selected text, like most editors.
    const { from, to, empty } = editor.state.selection;
    if (!empty && to - from < 100) setQuery(editor.state.doc.textBetween(from, to, " "));
    input.current?.focus();
    input.current?.select();
    return () => {
      editor.commands.clearSearch();
    };
  }, [editor]);

  useEffect(() => {
    editor.commands.setSearch(query, caseSensitive);
  }, [editor, query, caseSensitive]);

  const close = () => {
    onClose();
    editor.commands.focus();
  };

  return (
    <div className="border-b border-line bg-surface px-3 py-2" role="search" aria-label="Find in document" data-print-hide>
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.shiftKey) editor.commands.previousMatch();
                else editor.commands.nextMatch();
              }
              if (e.key === "Escape") close();
            }}
            placeholder="Find in document"
            aria-label="Find"
            className={field}
          />
          <span className="w-16 shrink-0 text-center text-xs tabular-nums text-ink-3" aria-live="polite">
            {query ? (state.count ? `${state.current + 1} of ${state.count}` : "No results") : ""}
          </span>
          <IconButton label="Match case" active={caseSensitive} onClick={() => setCaseSensitive((v) => !v)}>
            <CaseSensitive size={18} />
          </IconButton>
          <IconButton label="Previous match" shortcut="⇧Enter" disabled={!state.count} onClick={() => editor.commands.previousMatch()}>
            <ChevronUp size={17} />
          </IconButton>
          <IconButton label="Next match" shortcut="Enter" disabled={!state.count} onClick={() => editor.commands.nextMatch()}>
            <ChevronDown size={17} />
          </IconButton>
          {canEdit && (
            <IconButton label="Replace" active={showReplace} onClick={() => setShowReplace((v) => !v)}>
              <Replace size={17} />
            </IconButton>
          )}
          <IconButton label="Close find" tipSide="left" onClick={close}>
            <X size={17} />
          </IconButton>
        </div>
        {canEdit && showReplace && (
          <div className="flex items-center gap-1.5">
            <input
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  editor.commands.replaceCurrent(replacement);
                }
                if (e.key === "Escape") close();
              }}
              placeholder="Replace with"
              aria-label="Replace with"
              className={field}
            />
            <button
              type="button"
              disabled={!state.count}
              onClick={() => editor.commands.replaceCurrent(replacement)}
              className="h-8 shrink-0 rounded-md border border-line-strong px-3 text-[13px] font-medium text-ink hover:bg-raised disabled:opacity-45"
            >
              Replace
            </button>
            <button
              type="button"
              disabled={!state.count}
              onClick={() => editor.commands.replaceAll(replacement)}
              className="h-8 shrink-0 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-on hover:bg-accent-hover disabled:opacity-45"
            >
              Replace all
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
