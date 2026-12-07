import { useEditorState, type Editor } from "@tiptap/react";
import { ListTree } from "lucide-react";
import { SidePanel } from "./SidePanel";

type Heading = { level: number; text: string; pos: number };

/** Table of contents built from the document's headings. Click to jump. */
export function OutlinePanel({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const headings = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const list: Heading[] = [];
      e.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading") {
          list.push({ level: Number(node.attrs.level), text: node.textContent, pos });
          return false;
        }
        return node.type.name === "doc" || node.isBlock;
      });
      return list;
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  const jump = (pos: number) => {
    editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
  };

  return (
    <SidePanel title="Outline" onClose={onClose}>
      <nav aria-label="Document outline" className="flex-1 overflow-y-auto p-2">
        {headings?.length ? (
          <ul className="space-y-0.5">
            {headings.map((h, i) => (
              <li key={`${h.pos}-${i}`}>
                <button
                  type="button"
                  onClick={() => jump(h.pos)}
                  className={`block w-full truncate rounded-md py-1.5 pr-2 text-left text-sm hover:bg-raised ${
                    h.level === 1 ? "pl-2 font-semibold text-ink" : h.level === 2 ? "pl-5 text-ink" : "pl-8 text-ink-2"
                  }`}
                >
                  {h.text || <span className="text-ink-3">Empty heading</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <ListTree size={28} className="text-ink-3" />
            <p className="mt-3 font-medium text-ink">No headings yet</p>
            <p className="mt-1 text-[13px] text-ink-2">Headings you add appear here, so you can jump between sections.</p>
          </div>
        )}
      </nav>
    </SidePanel>
  );
}
