import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Columns3,
  PanelTop,
  Rows3,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
} from "lucide-react";

/** Floating table controls while the cursor is in a table. */
export function TableMenu({ editor }: { editor: Editor }) {
  const btn = (label: string, onClick: () => boolean, icon: React.ReactNode, danger = false) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
        danger ? "text-red-300 hover:bg-red-500/20 hover:text-red-200" : "text-white/80 hover:bg-white/10 hover:text-white"
      }`}
    >
      {icon}
    </button>
  );
  const sep = <span className="mx-0.5 h-5 w-px bg-white/20" aria-hidden />;
  const c = () => editor.chain().focus();

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="tableMenu"
      options={{ placement: "top", offset: 10 }}
      shouldShow={({ editor: e }) => e.isEditable && e.isActive("table") && e.state.selection.empty}
      getReferencedVirtualElement={() => {
        // Anchor to the whole table, not the cursor.
        const { $from } = editor.state.selection;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === "table") {
            const dom = editor.view.nodeDOM($from.before(d)) as HTMLElement | null;
            if (dom) return { getBoundingClientRect: () => dom.getBoundingClientRect(), getClientRects: () => dom.getClientRects() };
          }
        }
        return null;
      }}
      className="flex items-center gap-0.5 rounded-lg bg-[#18202b] p-1 shadow-pop dark:bg-[#2a3440]"
      data-print-hide
    >
      {btn("Insert row above", () => c().addRowBefore().run(), <BetweenHorizontalStart size={16} />)}
      {btn("Insert row below", () => c().addRowAfter().run(), <BetweenHorizontalEnd size={16} />)}
      {btn("Delete row", () => c().deleteRow().run(), <Rows3 size={16} />)}
      {sep}
      {btn("Insert column left", () => c().addColumnBefore().run(), <BetweenVerticalStart size={16} />)}
      {btn("Insert column right", () => c().addColumnAfter().run(), <BetweenVerticalEnd size={16} />)}
      {btn("Delete column", () => c().deleteColumn().run(), <Columns3 size={16} />)}
      {sep}
      {btn("Header row on/off", () => c().toggleHeaderRow().run(), <PanelTop size={16} />)}
      {btn("Merge cells", () => c().mergeCells().run(), <TableCellsMerge size={16} />)}
      {btn("Split cell", () => c().splitCell().run(), <TableCellsSplit size={16} />)}
      {sep}
      {btn("Delete table", () => c().deleteTable().run(), <Trash2 size={16} />, true)}
    </BubbleMenu>
  );
}
