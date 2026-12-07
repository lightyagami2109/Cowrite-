import { useEffect, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  Bold,
  Code,
  ExternalLink,
  Italic,
  Link2,
  MessageSquarePlus,
  Pencil,
  Strikethrough,
  Underline,
  Unlink,
} from "lucide-react";
import { MOD } from "./Toolbar";
import { LinkEditor } from "./LinkEditor";

const shell = "flex items-center gap-0.5 rounded-lg bg-[#18202b] p-1 text-white shadow-pop dark:bg-[#2a3440]";

function DarkButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium transition-colors ${
        active ? "bg-white/20 text-white" : "text-white/80 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

/** Floating menu above selected text, like Google Docs / Notion. */
export function SelectionMenu({ editor, onComment }: { editor: Editor; onComment: () => void }) {
  const [editingLink, setEditingLink] = useState(false);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      link: e.isActive("link"),
    }),
  });
  const run = (fn: () => void) => () => fn();

  // ⌘K opens the link field.
  useEffect(() => {
    const dom = editor.view.dom;
    const open = () => {
      if (!editor.state.selection.empty) setEditingLink(true);
    };
    dom.addEventListener("cowrite:edit-link", open);
    return () => dom.removeEventListener("cowrite:edit-link", open);
  }, [editor]);

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="selectionMenu"
      options={{ placement: "top", offset: 8, onHide: () => setEditingLink(false) }}
      shouldShow={({ editor: e, from, to }) =>
        e.isEditable && from !== to && !e.isActive("codeBlock") && !e.isActive("image")
      }
      className={shell}
      data-print-hide
    >
      {editingLink ? (
        <LinkEditor editor={editor} dark onDone={() => setEditingLink(false)} />
      ) : (
        <>
          <DarkButton label={`Bold (${MOD}B)`} active={s.bold} onClick={run(() => editor.chain().focus().toggleBold().run())}>
            <Bold size={16} strokeWidth={2.4} />
          </DarkButton>
          <DarkButton label={`Italic (${MOD}I)`} active={s.italic} onClick={run(() => editor.chain().focus().toggleItalic().run())}>
            <Italic size={16} />
          </DarkButton>
          <DarkButton label={`Underline (${MOD}U)`} active={s.underline} onClick={run(() => editor.chain().focus().toggleUnderline().run())}>
            <Underline size={16} />
          </DarkButton>
          <DarkButton label="Strikethrough" active={s.strike} onClick={run(() => editor.chain().focus().toggleStrike().run())}>
            <Strikethrough size={16} />
          </DarkButton>
          <DarkButton label="Inline code" active={s.code} onClick={run(() => editor.chain().focus().toggleCode().run())}>
            <Code size={16} />
          </DarkButton>
          <DarkButton label={s.link ? "Edit link" : `Add link (${MOD}K)`} active={s.link} onClick={() => setEditingLink(true)}>
            <Link2 size={16} />
          </DarkButton>
          <span className="mx-0.5 h-5 w-px bg-white/20" aria-hidden />
          <DarkButton label="Add comment" onClick={onComment}>
            <MessageSquarePlus size={16} />
            Comment
          </DarkButton>
        </>
      )}
    </BubbleMenu>
  );
}

/** When the cursor is inside a link: show where it goes, with open / edit / remove. */
export function LinkMenu({ editor }: { editor: Editor }) {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const dom = editor.view.dom;
    const open = () => {
      if (editor.state.selection.empty && editor.isActive("link")) setEditing(true);
    };
    dom.addEventListener("cowrite:edit-link", open);
    return () => dom.removeEventListener("cowrite:edit-link", open);
  }, [editor]);
  const href = useEditorState({ editor, selector: ({ editor: e }) => (e.getAttributes("link").href as string | undefined) ?? "" });

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="linkMenu"
      options={{ placement: "bottom-start", offset: 6, onHide: () => setEditing(false) }}
      shouldShow={({ editor: e, from, to }) => from === to && e.isActive("link")}
      className={shell}
      data-print-hide
    >
      {editing ? (
        <LinkEditor editor={editor} dark onDone={() => setEditing(false)} />
      ) : (
        <>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-8 max-w-64 items-center gap-1.5 truncate rounded-md px-2 text-[13px] text-white/90 hover:bg-white/10"
          >
            <ExternalLink size={14} className="shrink-0" />
            <span className="truncate">{href}</span>
          </a>
          {editor.isEditable && (
            <>
              <DarkButton label="Edit link" onClick={() => setEditing(true)}>
                <Pencil size={15} />
              </DarkButton>
              <DarkButton label="Remove link" onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()}>
                <Unlink size={15} />
              </DarkButton>
            </>
          )}
        </>
      )}
    </BubbleMenu>
  );
}
