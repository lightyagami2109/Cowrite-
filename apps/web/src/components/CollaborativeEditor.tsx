import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EditorContent, Extension, useEditor, useEditorState, type Editor } from "@tiptap/react";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Placeholder } from "@tiptap/extensions";
import type { AwarenessUser } from "@cowrite/shared";
import type { CollabSession } from "../hooks/useCollaboration";
import { baseExtensions } from "../editor/extensions";
import { Search } from "../editor/search";
import { SlashCommand, slashItems } from "../editor/slash-command";
import { uploadImage } from "../lib/api";
import { Toolbar } from "./Toolbar";
import { LinkMenu, SelectionMenu } from "./SelectionMenu";
import { TableMenu } from "./TableMenu";
import { FindBar } from "./FindBar";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { toast } from "./Toaster";

type Props = CollabSession & {
  docId: string;
  user: AwarenessUser;
  editable: boolean;
  title: string;
  onTitleChange: (title: string) => void;
  titleReady: boolean;
  banner?: React.ReactNode;
  onEditor: (editor: Editor | null) => void;
  onStartComment: () => void;
  onCommentClick: (threadId: string) => void;
};

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const imageFiles = (list: FileList | null | undefined) => [...(list ?? [])].filter((f) => IMAGE_TYPES.includes(f.type));

export function CollaborativeEditor({
  doc,
  provider,
  docId,
  user,
  editable,
  title,
  onTitleChange,
  titleReady,
  banner,
  onEditor,
  onStartComment,
  onCommentClick,
}: Props) {
  const [findOpen, setFindOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Keep the latest callbacks without re-creating the editor.
  const startComment = useRef(onStartComment);
  startComment.current = onStartComment;
  const commentClick = useRef(onCommentClick);
  commentClick.current = onCommentClick;
  const editorRef = useRef<Editor | null>(null);

  /** Upload images and insert them at `pos` (or at the cursor). */
  const insertImages = useRef(async (files: File[], pos?: number) => {
    const editor = editorRef.current;
    if (!editor || !files.length) return;
    for (const file of files) {
      try {
        toast(`Uploading ${file.name || "image"}…`);
        const src = await uploadImage(docId, file);
        const chain = editor.chain().focus();
        if (pos !== undefined) chain.insertContentAt(pos, { type: "image", attrs: { src, alt: file.name } }).run();
        else chain.setImage({ src, alt: file.name }).run();
      } catch (err) {
        toast((err as Error).message, "error");
      }
    }
  });

  const pickImage = useRef(() => fileInput.current?.click());
  const items = useMemo(() => slashItems(() => pickImage.current()), []);

  const editor = useEditor(
    {
      extensions: [
        ...baseExtensions(doc),
        CollaborationCaret.configure({ provider, user }),
        Placeholder.configure({
          placeholder: ({ node }) => (node.type.name === "heading" ? "Heading" : "Type / for blocks, or just start writing…"),
        }),
        Search,
        SlashCommand(() => items),
        Extension.create({
          name: "cowriteShortcuts",
          addKeyboardShortcuts: () => ({
            "Mod-Alt-m": () => (startComment.current(), true),
            "Mod-f": () => (setFindOpen(true), true),
            "Mod-/": () => (setShortcutsOpen(true), true),
            "Mod-k": ({ editor: e }) => {
              e.view.dom.dispatchEvent(new CustomEvent("cowrite:edit-link"));
              return true;
            },
            "Mod-\\": ({ editor: e }) => e.chain().unsetAllMarks().clearNodes().run(),
          }),
        }),
      ],
      editable,
      editorProps: {
        attributes: { class: "cowrite-editor", "aria-label": "Document body", spellcheck: "true" },
        handleClick: (_view, _pos, event) => {
          const id = (event.target as HTMLElement).closest?.("[data-comment-id]")?.getAttribute("data-comment-id");
          if (id) commentClick.current(id);
          return false;
        },
        handlePaste: (_view, event) => {
          const files = imageFiles(event.clipboardData?.files);
          if (!files.length) return false;
          void insertImages.current(files);
          return true;
        },
        handleDrop: (view, event) => {
          const files = imageFiles((event as DragEvent).dataTransfer?.files);
          if (!files.length) return false;
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void insertImages.current(files, at?.pos);
          return true;
        },
      },
    },
    [doc, provider],
  );
  editorRef.current = editor;

  useEffect(() => {
    onEditor(editor);
    return () => onEditor(null);
  }, [editor, onEditor]);

  // Name or colour changed: update our cursor for everyone.
  useEffect(() => {
    editor?.commands.updateUser(user);
  }, [editor, user]);

  // Role changed (e.g. editor -> viewer): lock or unlock the editor.
  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  // Find works for viewers too (the editor is read-only, so ⌘F is caught here).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && !e.altKey) {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const counts = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return { words: 0, chars: 0, selected: 0 };
      const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);
      const text = e.state.doc.textContent;
      const { from, to, empty } = e.state.selection;
      return {
        words: words(text),
        chars: text.length,
        selected: empty ? 0 : words(e.state.doc.textBetween(from, to, " ")),
      };
    },
  });

  if (!editor) return null;
  const minutes = Math.max(1, Math.round((counts?.words ?? 0) / 220));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {editable ? (
        <Toolbar
          editor={editor}
          onComment={onStartComment}
          onPickImage={() => pickImage.current()}
          onFind={() => setFindOpen(true)}
          onShortcuts={() => setShortcutsOpen(true)}
        />
      ) : (
        banner
      )}
      {findOpen && <FindBar editor={editor} canEdit={editable} onClose={() => setFindOpen(false)} />}
      <div className="flex-1 overflow-y-auto bg-desk print:overflow-visible print:bg-white">
        <article className="mx-auto max-w-[52rem] bg-paper px-6 pb-16 pt-10 sm:my-10 sm:rounded-xl sm:px-16 sm:pt-16 sm:shadow-paper print:m-0 print:max-w-none print:p-0 print:shadow-none">
          <TitleField value={title} onChange={onTitleChange} editable={editable} ready={titleReady} editor={editor} />
          <EditorContent editor={editor} />
        </article>
        <p className="pb-8 text-center text-xs text-ink-3" data-print-hide>
          {counts?.selected ? `${counts.selected.toLocaleString()} of ` : ""}
          {(counts?.words ?? 0).toLocaleString()} {counts?.words === 1 ? "word" : "words"},{" "}
          {(counts?.chars ?? 0).toLocaleString()} characters, about {minutes} min read
        </p>
      </div>
      {editable && (
        <>
          <SelectionMenu editor={editor} onComment={onStartComment} />
          <LinkMenu editor={editor} />
          <TableMenu editor={editor} />
          <input
            ref={fileInput}
            type="file"
            accept={IMAGE_TYPES.join(",")}
            multiple
            hidden
            onChange={(e) => {
              void insertImages.current(imageFiles(e.target.files));
              e.target.value = "";
            }}
          />
        </>
      )}
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}

/** The title sits on the page like in a real document; Enter jumps into the body. */
function TitleField({
  value,
  onChange,
  editable,
  ready,
  editor,
}: {
  value: string;
  onChange: (v: string) => void;
  editable: boolean;
  ready: boolean;
  editor: Editor;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ""))}
      onKeyDown={(e) => {
        if (e.key === "Enter" || (e.key === "ArrowDown" && e.currentTarget.selectionStart === value.length)) {
          e.preventDefault();
          // Focus synchronously so the next keystroke lands in the body, not the title.
          editor.view.focus();
          editor.commands.focus("start");
        }
      }}
      placeholder="Untitled"
      aria-label="Document title"
      readOnly={!editable}
      disabled={!ready}
      maxLength={120}
      className="doc-title mb-6 block w-full resize-none overflow-hidden bg-transparent text-ink outline-none placeholder:text-ink-3/60 disabled:opacity-60"
    />
  );
}
