import { ALT, MOD, SHIFT } from "./Toolbar";
import { Kbd, Modal } from "./ui";

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: "Text",
    items: [
      ["Bold", `${MOD}B`],
      ["Italic", `${MOD}I`],
      ["Underline", `${MOD}U`],
      ["Strikethrough", `${MOD}${SHIFT}S`],
      ["Inline code", `${MOD}E`],
      ["Superscript", `${MOD}.`],
      ["Subscript", `${MOD},`],
      ["Link", `${MOD}K`],
      ["Clear formatting", `${MOD}\\`],
    ],
  },
  {
    title: "Paragraphs",
    items: [
      ["Normal text", `${MOD}${ALT}0`],
      ["Heading 1 to 3", `${MOD}${ALT}1 to 3`],
      ["Bullet list", `${MOD}${SHIFT}8`],
      ["Numbered list", `${MOD}${SHIFT}7`],
      ["Checklist", `${MOD}${SHIFT}9`],
      ["Quote", `${MOD}${SHIFT}B`],
      ["Code block", `${MOD}${ALT}C`],
      ["Align left / center / right / justify", `${MOD}${SHIFT}L E R J`],
      ["Indent / outdent in a list", `Tab / ${SHIFT}Tab`],
    ],
  },
  {
    title: "Document",
    items: [
      ["Insert a block", "/"],
      ["Find and replace", `${MOD}F`],
      ["Comment on selection", `${MOD}${ALT}M`],
      ["Undo / redo", `${MOD}Z / ${MOD}${SHIFT}Z`],
      ["Print or save as PDF", `${MOD}P`],
      ["This list", `${MOD}/`],
    ],
  },
  {
    title: "Typing shortcuts",
    items: [
      ["# Heading, ## Heading 2", "# space"],
      ["Bullet list", "- space"],
      ["Numbered list", "1. space"],
      ["Checklist", "[ ] space"],
      ["Quote", "> space"],
      ["Code block", "``` space"],
      ["Divider", "---"],
      ["Smart quotes and dashes", '" ... --'],
    ],
  },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3 className="mb-2 text-[13px] font-semibold text-ink">{g.title}</h3>
            <dl className="divide-y divide-line">
              {g.items.map(([label, keys]) => (
                <div key={label} className="flex items-center justify-between gap-4 py-1.5">
                  <dt className="text-[13px] text-ink-2">{label}</dt>
                  <dd>
                    <Kbd>{keys}</Kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
