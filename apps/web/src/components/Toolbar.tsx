import { useEditorState, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  ChevronDown,
  Code,
  Code2,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Keyboard,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  MessageSquarePlus,
  Minus,
  Plus,
  Quote,
  Redo2,
  RemoveFormatting,
  Search,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  Underline,
  Undo2,
  Image as ImageIcon,
} from "lucide-react";
import { FONTS, HIGHLIGHT_COLORS, TEXT_COLORS } from "../editor/palette";
import { LinkEditor, normalizeUrl } from "./LinkEditor";
import { IconButton, Menu, MenuItem, MenuSeparator } from "./ui";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl+";
export const ALT = isMac ? "⌥" : "Alt+";
export const SHIFT = isMac ? "⇧" : "Shift+";

const Divider = () => <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden />;

type BlockStyle = "paragraph" | "h1" | "h2" | "h3";

export type ToolbarProps = {
  editor: Editor;
  onComment: () => void;
  onPickImage: () => void;
  onFind: () => void;
  onShortcuts: () => void;
};

/** A trigger that looks like a toolbar button, for dropdown menus. */
function MenuButton({ children, active, wide }: { children: React.ReactNode; active?: boolean; wide?: boolean }) {
  return (
    <span
      className={`flex h-8 shrink-0 items-center gap-0.5 rounded-lg px-1.5 transition-colors ${wide ? "min-w-[5.75rem] justify-between pl-2" : ""} ${
        active ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-raised hover:text-ink"
      }`}
    >
      {children}
      <ChevronDown size={14} className="opacity-60" />
    </span>
  );
}

function Swatches({
  title,
  swatches,
  current,
  onPick,
  onReset,
  kind,
}: {
  title: string;
  swatches: { name: string; value: string }[];
  current: string | undefined;
  onPick: (value: string) => void;
  onReset: () => void;
  kind: "text" | "highlight";
}) {
  return (
    <div className="w-56 p-2">
      <p className="px-1 pb-2 text-xs font-medium text-ink-3">{title}</p>
      <div className="grid grid-cols-5 gap-1.5">
        <button
          type="button"
          onClick={onReset}
          aria-label="Default"
          title="Default"
          aria-pressed={!current}
          className={`flex h-8 items-center justify-center rounded-md border border-line text-[13px] font-semibold text-ink hover:bg-raised ${
            !current ? "ring-2 ring-accent" : ""
          }`}
        >
          {kind === "text" ? "A" : "∅"}
        </button>
        {swatches.map((s) => (
          <button
            key={s.name}
            type="button"
            onClick={() => onPick(s.value)}
            aria-label={s.name}
            title={s.name}
            aria-pressed={current === s.value}
            className={`flex h-8 items-center justify-center rounded-md border border-line text-[13px] font-semibold hover:scale-105 ${
              current === s.value ? "ring-2 ring-accent" : ""
            }`}
            style={kind === "text" ? { color: s.value } : { background: s.value, color: "var(--ink)" }}
          >
            A
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toolbar({ editor, onComment, onPickImage, onFind, onShortcuts }: ToolbarProps) {
  // Re-render only when these values change, not on every keystroke.
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: (e.isActive("heading", { level: 1 })
        ? "h1"
        : e.isActive("heading", { level: 2 })
          ? "h2"
          : e.isActive("heading", { level: 3 })
            ? "h3"
            : "paragraph") as BlockStyle,
      font: (e.getAttributes("textStyle").fontFamily as string | undefined) ?? null,
      color: e.getAttributes("textStyle").color as string | undefined,
      highlight: e.getAttributes("highlight").color as string | undefined,
      align: (["center", "right", "justify"].find((a) => e.isActive({ textAlign: a })) ?? "left") as string,
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      sup: e.isActive("superscript"),
      sub: e.isActive("subscript"),
      link: e.isActive("link"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      inList: e.isActive("listItem") || e.isActive("taskItem"),
      canSink: e.can().sinkListItem("listItem") || e.can().sinkListItem("taskItem"),
      canLift: e.can().liftListItem("listItem") || e.can().liftListItem("taskItem"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      hasSelection: !e.state.selection.empty,
    }),
  });

  const chain = () => editor.chain().focus();

  const setBlock = (value: BlockStyle) => {
    if (value === "paragraph") chain().setParagraph().run();
    else chain().setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run();
  };

  const listItemType = editor.isActive("taskItem") ? "taskItem" : "listItem";
  const fontName = FONTS.find((f) => f.value === s.font)?.name ?? "Serif";
  const AlignIcon = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify }[s.align] ?? AlignLeft;

  const insertImageFromLink = () => {
    const url = normalizeUrl(window.prompt("Image address (https://…)") ?? "");
    if (url) chain().setImage({ src: url }).run();
  };

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="flex min-h-11 flex-wrap items-center gap-0.5 border-b border-line bg-surface px-2 py-1 sm:px-3"
      data-print-hide
    >
      <IconButton label="Undo" shortcut={`${MOD}Z`} disabled={!s.canUndo} onClick={() => chain().undo().run()}>
        <Undo2 size={17} />
      </IconButton>
      <IconButton label="Redo" shortcut={`${MOD}${SHIFT}Z`} disabled={!s.canRedo} onClick={() => chain().redo().run()}>
        <Redo2 size={17} />
      </IconButton>
      <Divider />

      <label className="sr-only" htmlFor="block-style">
        Text style
      </label>
      <select
        id="block-style"
        value={s.block}
        onChange={(e) => setBlock(e.target.value as BlockStyle)}
        className="h-8 w-[8.25rem] shrink-0 cursor-pointer rounded-lg border-0 bg-transparent pl-2 pr-7 text-[13px] font-medium text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent"
      >
        <option value="paragraph">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>

      <Menu label="Font" tip="Font" align="left" trigger={<MenuButton wide><span className="text-[13px] font-medium text-ink">{fontName}</span></MenuButton>}>
        {(close) =>
          FONTS.map((f) => (
            <MenuItem
              key={f.name}
              onClick={() => {
                if (f.value) chain().setFontFamily(f.value).run();
                else chain().unsetFontFamily().run();
                close();
              }}
            >
              <span style={{ fontFamily: f.css }} className={fontName === f.name ? "font-semibold text-accent" : ""}>
                {f.name}
              </span>
            </MenuItem>
          ))
        }
      </Menu>
      <Divider />

      <IconButton label="Bold" shortcut={`${MOD}B`} active={s.bold} onClick={() => chain().toggleBold().run()}>
        <Bold size={17} strokeWidth={2.4} />
      </IconButton>
      <IconButton label="Italic" shortcut={`${MOD}I`} active={s.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic size={17} />
      </IconButton>
      <IconButton label="Underline" shortcut={`${MOD}U`} active={s.underline} onClick={() => chain().toggleUnderline().run()}>
        <Underline size={17} />
      </IconButton>
      <IconButton label="Strikethrough" shortcut={`${MOD}${SHIFT}S`} active={s.strike} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough size={17} />
      </IconButton>
      <Menu label="More text formats" tip="More formats" align="left" trigger={<MenuButton active={s.code || s.sup || s.sub}><Code size={17} /></MenuButton>}>
        {(close) => (
          <>
            <MenuItem icon={<Code size={16} />} hint={`${MOD}E`} onClick={() => (chain().toggleCode().run(), close())}>
              Inline code
            </MenuItem>
            <MenuItem icon={<Superscript size={16} />} hint={`${MOD}.`} onClick={() => (chain().toggleSuperscript().run(), close())}>
              Superscript
            </MenuItem>
            <MenuItem icon={<Subscript size={16} />} hint={`${MOD},`} onClick={() => (chain().toggleSubscript().run(), close())}>
              Subscript
            </MenuItem>
          </>
        )}
      </Menu>

      <Menu
        label="Text colour"
        tip="Text colour"
        align="left"
        trigger={
          <MenuButton active={Boolean(s.color)}>
            <Baseline size={17} style={s.color ? { color: s.color } : undefined} />
          </MenuButton>
        }
      >
        {(close) => (
          <Swatches
            title="Text colour"
            kind="text"
            swatches={TEXT_COLORS}
            current={s.color}
            onPick={(v) => (chain().setColor(v).run(), close())}
            onReset={() => (chain().unsetColor().run(), close())}
          />
        )}
      </Menu>
      <Menu
        label="Highlight colour"
        tip="Highlight"
        align="left"
        trigger={
          <MenuButton active={Boolean(s.highlight)}>
            <Highlighter size={17} />
          </MenuButton>
        }
      >
        {(close) => (
          <Swatches
            title="Highlight"
            kind="highlight"
            swatches={HIGHLIGHT_COLORS}
            current={s.highlight}
            onPick={(v) => (chain().setHighlight({ color: v }).run(), close())}
            onReset={() => (chain().unsetHighlight().run(), close())}
          />
        )}
      </Menu>
      <Menu label={s.link ? "Edit link" : "Add link"} tip={`Link   ${MOD}K`} align="left" trigger={<MenuButton active={s.link}><Link2 size={17} /></MenuButton>}>
        {(close) => (
          <div className="p-2">
            <LinkEditor editor={editor} onDone={close} />
          </div>
        )}
      </Menu>
      <Divider />

      <Menu label="Alignment" tip="Align" align="left" trigger={<MenuButton><AlignIcon size={17} /></MenuButton>}>
        {(close) => (
          <>
            {(
              [
                ["left", "Left", AlignLeft, `${MOD}${SHIFT}L`],
                ["center", "Center", AlignCenter, `${MOD}${SHIFT}E`],
                ["right", "Right", AlignRight, `${MOD}${SHIFT}R`],
                ["justify", "Justify", AlignJustify, `${MOD}${SHIFT}J`],
              ] as const
            ).map(([value, name, Icon, key]) => (
              <MenuItem key={value} icon={<Icon size={16} />} hint={key} onClick={() => (chain().setTextAlign(value).run(), close())}>
                <span className={s.align === value ? "font-semibold text-accent" : ""}>{name}</span>
              </MenuItem>
            ))}
          </>
        )}
      </Menu>
      <IconButton label="Bullet list" shortcut={`${MOD}${SHIFT}8`} active={s.bullet} onClick={() => chain().toggleBulletList().run()}>
        <List size={17} />
      </IconButton>
      <IconButton label="Numbered list" shortcut={`${MOD}${SHIFT}7`} active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered size={17} />
      </IconButton>
      <IconButton label="Checklist" shortcut={`${MOD}${SHIFT}9`} active={s.task} onClick={() => chain().toggleTaskList().run()}>
        <ListChecks size={17} />
      </IconButton>
      <IconButton label="Decrease indent" shortcut={`${SHIFT}Tab`} disabled={!s.canLift} onClick={() => chain().liftListItem(listItemType).run()}>
        <IndentDecrease size={17} />
      </IconButton>
      <IconButton label="Increase indent" shortcut="Tab" disabled={!s.canSink} onClick={() => chain().sinkListItem(listItemType).run()}>
        <IndentIncrease size={17} />
      </IconButton>
      <Divider />

      <Menu label="Insert" tip="Insert" align="left" trigger={<MenuButton><Plus size={17} /></MenuButton>}>
        {(close) => (
          <>
            <MenuItem icon={<ImagePlus size={16} />} onClick={() => (close(), onPickImage())}>
              Image from your computer
            </MenuItem>
            <MenuItem icon={<ImageIcon size={16} />} onClick={() => (close(), insertImageFromLink())}>
              Image from a link
            </MenuItem>
            <MenuItem icon={<Table size={16} />} onClick={() => (chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), close())}>
              Table
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<Quote size={16} />} hint={`${MOD}${SHIFT}B`} onClick={() => (chain().toggleBlockquote().run(), close())}>
              Quote
            </MenuItem>
            <MenuItem icon={<Code2 size={16} />} hint={`${MOD}${ALT}C`} onClick={() => (chain().toggleCodeBlock().run(), close())}>
              Code block
            </MenuItem>
            <MenuItem icon={<Minus size={16} />} onClick={() => (chain().setHorizontalRule().run(), close())}>
              Divider
            </MenuItem>
          </>
        )}
      </Menu>
      <IconButton label="Clear formatting" shortcut={`${MOD}\\`} onClick={() => chain().unsetAllMarks().clearNodes().run()}>
        <RemoveFormatting size={17} />
      </IconButton>
      <Divider />
      <button
        type="button"
        onClick={onComment}
        disabled={!s.hasSelection}
        aria-label="Comment on selection"
        data-tip={s.hasSelection ? `Comment   ${MOD}${ALT}M` : "Select text to comment"}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink disabled:opacity-45"
      >
        <MessageSquarePlus size={17} />
        <span className="hidden 2xl:inline">Comment</span>
      </button>

      <span className="flex-1" />
      <IconButton label="Find and replace" shortcut={`${MOD}F`} tipSide="left" onClick={onFind}>
        <Search size={17} />
      </IconButton>
      <IconButton label="Keyboard shortcuts" shortcut={`${MOD}/`} tipSide="left" onClick={onShortcuts}>
        <Keyboard size={17} />
      </IconButton>
    </div>
  );
}
