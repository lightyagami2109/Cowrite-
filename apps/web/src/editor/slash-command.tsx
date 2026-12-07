import { forwardRef, useEffect, useImperativeHandle, useState, type ReactNode } from "react";
import { Extension, ReactRenderer, type Editor, type Range } from "@tiptap/react";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { computePosition, flip, offset, shift } from "@floating-ui/dom";
import {
  Code2,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Table,
  Type,
} from "lucide-react";

export type SlashItem = {
  title: string;
  description: string;
  keywords: string;
  icon: ReactNode;
  run: (editor: Editor, range: Range) => void;
};

/** The "/" menu. `pickImage` opens the file chooser (images need an upload). */
export function slashItems(pickImage: () => void): SlashItem[] {
  const block = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range);
  return [
    { title: "Text", description: "Plain paragraph", keywords: "paragraph normal", icon: <Type size={18} />, run: (e, r) => block(e, r).setParagraph().run() },
    { title: "Heading 1", description: "Big section title", keywords: "h1 title", icon: <Heading1 size={18} />, run: (e, r) => block(e, r).setHeading({ level: 1 }).run() },
    { title: "Heading 2", description: "Medium section title", keywords: "h2 subtitle", icon: <Heading2 size={18} />, run: (e, r) => block(e, r).setHeading({ level: 2 }).run() },
    { title: "Heading 3", description: "Small section title", keywords: "h3", icon: <Heading3 size={18} />, run: (e, r) => block(e, r).setHeading({ level: 3 }).run() },
    { title: "Bullet list", description: "Simple list with dots", keywords: "ul unordered", icon: <List size={18} />, run: (e, r) => block(e, r).toggleBulletList().run() },
    { title: "Numbered list", description: "List with numbers", keywords: "ol ordered 1.", icon: <ListOrdered size={18} />, run: (e, r) => block(e, r).toggleOrderedList().run() },
    { title: "Checklist", description: "Tasks you can tick off", keywords: "todo task checkbox", icon: <ListChecks size={18} />, run: (e, r) => block(e, r).toggleTaskList().run() },
    { title: "Table", description: "3 × 3 grid with a header row", keywords: "grid columns rows", icon: <Table size={18} />, run: (e, r) => block(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { title: "Image", description: "Upload from your computer", keywords: "picture photo upload", icon: <ImagePlus size={18} />, run: (e, r) => (block(e, r).run(), pickImage()) },
    { title: "Quote", description: "Highlight a quotation", keywords: "blockquote citation", icon: <Quote size={18} />, run: (e, r) => block(e, r).toggleBlockquote().run() },
    { title: "Code block", description: "Code with monospace font", keywords: "code snippet pre", icon: <Code2 size={18} />, run: (e, r) => block(e, r).toggleCodeBlock().run() },
    { title: "Divider", description: "Horizontal line", keywords: "hr rule separator line", icon: <Minus size={18} />, run: (e, r) => block(e, r).setHorizontalRule().run() },
  ];
}

type MenuHandle = { onKeyDown: (event: KeyboardEvent) => boolean };

const SlashMenu = forwardRef<MenuHandle, SuggestionProps<SlashItem>>(function SlashMenu({ items, command }, ref) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [items]);

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") return setActive((a) => (a + 1) % items.length), true;
      if (event.key === "ArrowUp") return setActive((a) => (a - 1 + items.length) % items.length), true;
      if (event.key === "Enter" || event.key === "Tab") {
        const item = items[active];
        if (item) command(item);
        return true;
      }
      return false;
    },
  }));

  useEffect(() => {
    document.getElementById(`slash-item-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!items.length) {
    return <div className="w-72 rounded-xl border border-line bg-surface p-3 text-[13px] text-ink-3 shadow-pop">No matching blocks</div>;
  }
  return (
    <div
      role="listbox"
      aria-label="Insert a block"
      className="max-h-80 w-72 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop"
    >
      <p className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-ink-3">Blocks</p>
      {items.map((item, i) => (
        <button
          key={item.title}
          id={`slash-item-${i}`}
          type="button"
          role="option"
          aria-selected={i === active}
          onMouseEnter={() => setActive(i)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => command(item)}
          className={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left ${i === active ? "bg-raised" : ""}`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-2">
            {item.icon}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-ink">{item.title}</span>
            <span className="block truncate text-xs text-ink-3">{item.description}</span>
          </span>
        </button>
      ))}
    </div>
  );
});

/** Type "/" anywhere to insert a block, like Notion. */
export function SlashCommand(getItems: () => SlashItem[]) {
  return Extension.create({
    name: "slashCommand",
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem>({
          editor: this.editor,
          char: "/",
          allowSpaces: false,
          // Not inside code, and not in the middle of a word (URLs, dates like 1/2).
          allow: ({ state, range }) => {
            const $from = state.doc.resolve(range.from);
            if ($from.parent.type.name === "codeBlock") return false;
            const before = state.doc.textBetween(Math.max($from.start(), range.from - 1), range.from);
            return before === "" || /\s/.test(before);
          },
          items: ({ query }) => {
            const q = query.toLowerCase();
            return getItems().filter((i) => `${i.title} ${i.keywords}`.toLowerCase().includes(q)).slice(0, 12);
          },
          command: ({ editor, range, props }) => props.run(editor, range),
          render: () => {
            let renderer: ReactRenderer<MenuHandle, SuggestionProps<SlashItem>> | null = null;
            const place = (props: SuggestionProps<SlashItem>) => {
              const el = renderer?.element as HTMLElement | undefined;
              const rect = props.clientRect?.();
              if (!el || !rect) return;
              const virtual = { getBoundingClientRect: () => rect };
              void computePosition(virtual, el, {
                placement: "bottom-start",
                strategy: "fixed",
                middleware: [offset(6), flip(), shift({ padding: 8 })],
              }).then(({ x, y }) => Object.assign(el.style, { left: `${x}px`, top: `${y}px` }));
            };
            return {
              onStart: (props) => {
                renderer = new ReactRenderer(SlashMenu, { props, editor: props.editor });
                const el = renderer.element as HTMLElement;
                Object.assign(el.style, { position: "fixed", zIndex: "45", left: "0", top: "0" });
                el.setAttribute("data-print-hide", "");
                document.body.appendChild(el);
                place(props);
              },
              onUpdate: (props) => {
                renderer?.updateProps(props);
                place(props);
              },
              onKeyDown: ({ event }) => {
                if (event.key === "Escape") {
                  renderer?.destroy();
                  renderer?.element.remove();
                  renderer = null;
                  return true;
                }
                return renderer?.ref?.onKeyDown(event) ?? false;
              },
              onExit: () => {
                renderer?.destroy();
                renderer?.element.remove();
                renderer = null;
              },
            };
          },
        }),
      ];
    },
  });
}
