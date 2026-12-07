import type { JSONContent } from "@tiptap/react";
import { FONTS, toHex } from "../editor/palette";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function downloadFile(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeFileName = (title: string) =>
  (title.trim() || "Untitled").replace(/[^\p{L}\p{N} _-]+/gu, "").slice(0, 80) || "Untitled";

/** Uploaded images use relative URLs; exported files need full ones. */
const absolute = (src: string) => new URL(src, window.location.origin).href;

type Mark = NonNullable<JSONContent["marks"]>[number];
const markOf = (n: JSONContent, type: string): Mark | undefined => n.marks?.find((m) => m.type === type);
const textOf = (n: JSONContent): string =>
  n.text ?? (n.type === "hardBreak" ? "\n" : (n.content ?? []).map(textOf).join(""));

/* ------------------------------------------------------------------ */
/* Markdown                                                            */
/* ------------------------------------------------------------------ */

export function toMarkdown(doc: JSONContent, title: string): string {
  const body = mdBlocks(doc.content ?? [], "").trim();
  return `${title ? `# ${title}\n\n` : ""}${body}\n`;
}

function mdBlocks(nodes: JSONContent[], indent: string): string {
  return nodes.map((n) => mdBlock(n, indent)).filter((s) => s !== "").join("\n\n");
}

function mdBlock(node: JSONContent, indent: string): string {
  const children = node.content ?? [];
  switch (node.type) {
    case "heading":
      return `${indent}${"#".repeat(Number(node.attrs?.level ?? 1))} ${mdInline(children)}`;
    case "paragraph":
      return indent + mdInline(children);
    case "blockquote":
      return mdBlocks(children, "")
        .split("\n")
        .map((line) => `${indent}> ${line}`.trimEnd())
        .join("\n");
    case "codeBlock":
      return `${indent}\`\`\`${node.attrs?.language ?? ""}\n${textOf(node)}\n${indent}\`\`\``;
    case "horizontalRule":
      return `${indent}---`;
    case "image":
      return `${indent}![${node.attrs?.alt ?? ""}](${absolute(String(node.attrs?.src ?? ""))})`;
    case "bulletList":
      return mdList(children, indent, () => "- ");
    case "orderedList":
      return mdList(children, indent, (i) => `${Number(node.attrs?.start ?? 1) + i}. `);
    case "taskList":
      return mdList(children, indent, (_i, item) => `- [${item.attrs?.checked ? "x" : " "}] `);
    case "table":
      return mdTable(node, indent);
    default:
      return mdInline(children);
  }
}

function mdList(items: JSONContent[], indent: string, marker: (i: number, item: JSONContent) => string) {
  return items
    .map((item, i) => {
      const prefix = marker(i, item);
      const inner = mdBlocks(item.content ?? [], indent + " ".repeat(Math.min(prefix.length, 4))).trimStart();
      return `${indent}${prefix}${inner}`;
    })
    .join("\n");
}

function mdTable(node: JSONContent, indent: string) {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => mdBlocks(cell.content ?? [], "").replace(/\n+/g, " ").replace(/\|/g, "\\|")),
  );
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const line = (cells: string[]) => `${indent}| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(rows[0]!), `${indent}|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

const mdEscape = (text: string) => text.replace(/([\\`*_[\]#])/g, "\\$1");

function mdInline(nodes: JSONContent[]): string {
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "  \n";
      if (n.type === "image") return `![${n.attrs?.alt ?? ""}](${absolute(String(n.attrs?.src ?? ""))})`;
      let text = n.text ?? "";
      if (markOf(n, "code")) return `\`${text}\``;
      text = mdEscape(text);
      if (markOf(n, "bold")) text = `**${text}**`;
      if (markOf(n, "italic")) text = `*${text}*`;
      if (markOf(n, "strike")) text = `~~${text}~~`;
      if (markOf(n, "underline")) text = `<u>${text}</u>`;
      if (markOf(n, "superscript")) text = `<sup>${text}</sup>`;
      if (markOf(n, "subscript")) text = `<sub>${text}</sub>`;
      if (markOf(n, "highlight")) text = `<mark>${text}</mark>`;
      const link = markOf(n, "link");
      if (link && typeof link.attrs?.href === "string") text = `[${text}](${link.attrs.href})`;
      return text;
    })
    .join("");
}

/* ------------------------------------------------------------------ */
/* HTML and plain text                                                 */
/* ------------------------------------------------------------------ */

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A standalone web page: colours become real hex values, images get full URLs. */
export function toHtml(editorHtml: string, title: string): string {
  const body = editorHtml
    .replace(/var\(--(?:tc|hl)-[a-z]+\)/g, (v) => toHex(v) ?? "inherit")
    .replace(/var\(--font-sans\)/g, "Helvetica, Arial, sans-serif")
    .replace(/<span class="comment-mark"[^>]*>(.*?)<\/span>/g, "$1")
    .replace(/src="(\/api\/images\/[^"]+)"/g, (_m, src: string) => `src="${absolute(src)}"`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title || "Untitled")}</title>
<style>
  body { max-width: 46rem; margin: 3rem auto; padding: 0 1.5rem; font: 18px/1.7 Georgia, serif; color: #18202b; }
  h1, h2, h3 { line-height: 1.25; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #c3cbd3; padding: 6px 10px; vertical-align: top; }
  th { background: #f5f7f8; text-align: left; }
  blockquote { border-left: 3px solid #0b6b69; margin-left: 0; padding-left: 1em; color: #4a5462; font-style: italic; }
  pre { background: #f5f7f8; padding: 1em; border-radius: 8px; overflow-x: auto; }
  ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
  ul[data-type="taskList"] li { display: flex; gap: 0.5em; }
  ul[data-type="taskList"] p { margin: 0; }
</style>
</head>
<body>
<h1>${escapeHtml(title || "Untitled")}</h1>
${body}
</body>
</html>
`;
}

/** Readable plain text: lists keep bullets/numbers/checkboxes, tables become tab-separated rows. */
export function toPlainText(doc: JSONContent, title: string): string {
  const blocks = (nodes: JSONContent[], indent: string): string =>
    nodes.map((n) => block(n, indent)).filter((t) => t !== "").join("\n\n");
  const list = (items: JSONContent[], indent: string, marker: (i: number, item: JSONContent) => string) =>
    items
      .map((item, i) => {
        const [first, ...rest] = item.content ?? [];
        const head = `${indent}${marker(i, item)}${textOf(first ?? {})}`;
        const sub = rest.map((r) => block(r, indent + "    ")).filter(Boolean).join("\n");
        return sub ? `${head}\n${sub}` : head;
      })
      .join("\n");
  const block = (n: JSONContent, indent: string): string => {
    const children = n.content ?? [];
    switch (n.type) {
      case "bulletList":
        return list(children, indent, () => "• ");
      case "orderedList":
        return list(children, indent, (i) => `${Number(n.attrs?.start ?? 1) + i}. `);
      case "taskList":
        return list(children, indent, (_i, item) => (item.attrs?.checked ? "[x] " : "[ ] "));
      case "table":
        return children.map((row) => indent + (row.content ?? []).map((cell) => textOf(cell).replace(/\s+/g, " ").trim()).join("\t")).join("\n");
      case "blockquote":
        return blocks(children, indent + "    ");
      case "horizontalRule":
        return `${indent}----------`;
      case "image":
        return n.attrs?.alt ? `${indent}[Image: ${n.attrs.alt}]` : "";
      default:
        return indent + textOf(n);
    }
  };
  return `${title || "Untitled"}\n\n${blocks(doc.content ?? [], "").trim()}\n`;
}

/* ------------------------------------------------------------------ */
/* Word (.docx), loaded only when someone exports                      */
/* ------------------------------------------------------------------ */

export async function toDocx(doc: JSONContent, title: string): Promise<Blob> {
  const d = await import("docx");
  type Block = InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>;
  type Inline = InstanceType<typeof d.TextRun> | InstanceType<typeof d.ExternalHyperlink> | InstanceType<typeof d.ImageRun>;

  const ALIGN: Record<string, (typeof d.AlignmentType)[keyof typeof d.AlignmentType]> = {
    left: d.AlignmentType.LEFT,
    center: d.AlignmentType.CENTER,
    right: d.AlignmentType.RIGHT,
    justify: d.AlignmentType.JUSTIFIED,
  };
  const HEADINGS = [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3];

  const run = (n: JSONContent, extra: { code?: boolean; link?: boolean } = {}) => {
    const style = markOf(n, "textStyle")?.attrs ?? {};
    const color = toHex(style.color as string | undefined);
    const highlight = toHex(markOf(n, "highlight")?.attrs?.color as string | undefined) ?? (markOf(n, "highlight") ? "#fde68a" : null);
    const font = FONTS.find((f) => f.value === style.fontFamily)?.docx;
    const code = extra.code || Boolean(markOf(n, "code"));
    return new d.TextRun({
      text: n.text ?? "",
      bold: Boolean(markOf(n, "bold")),
      italics: Boolean(markOf(n, "italic")),
      strike: Boolean(markOf(n, "strike")),
      underline: markOf(n, "underline") || extra.link ? {} : undefined,
      superScript: Boolean(markOf(n, "superscript")),
      subScript: Boolean(markOf(n, "subscript")),
      color: extra.link ? "1F5FBF" : color?.replace("#", ""),
      shading: highlight ? { type: d.ShadingType.CLEAR, fill: highlight.replace("#", ""), color: "auto" } : undefined,
      font: code ? "Courier New" : font,
    });
  };

  const imageRun = async (src: string): Promise<InstanceType<typeof d.ImageRun> | null> => {
    try {
      const blob = await (await fetch(absolute(src))).blob();
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, 600 / bitmap.width);
      const width = Math.round(bitmap.width * scale);
      const height = Math.round(bitmap.height * scale);
      // Word reads PNG/JPEG reliably: redraw anything else as PNG.
      let data: ArrayBuffer;
      let type: "png" | "jpg" = blob.type === "image/jpeg" ? "jpg" : "png";
      if (blob.type === "image/png" || blob.type === "image/jpeg") data = await blob.arrayBuffer();
      else {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
        data = await (await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/png"))).arrayBuffer();
        type = "png";
      }
      return new d.ImageRun({ type, data, transformation: { width, height } });
    } catch {
      return null; // image could not be loaded (offline, blocked): skip it
    }
  };

  const inlines = async (nodes: JSONContent[]): Promise<Inline[]> => {
    const out: Inline[] = [];
    for (const n of nodes) {
      if (n.type === "hardBreak") out.push(new d.TextRun({ text: "", break: 1 }));
      else if (n.type === "image") {
        const img = await imageRun(String(n.attrs?.src ?? ""));
        if (img) out.push(img);
      } else {
        const link = markOf(n, "link");
        if (link && typeof link.attrs?.href === "string") {
          out.push(new d.ExternalHyperlink({ link: link.attrs.href, children: [run(n, { link: true })] }));
        } else out.push(run(n));
      }
    }
    return out;
  };

  type Ctx = { level?: number; list?: "bullet" | "ordered" | "task"; quote?: boolean; instance?: number };
  const blocks = async (nodes: JSONContent[], ctx: Ctx = {}): Promise<Block[]> => {
    const out: Block[] = [];
    for (const n of nodes) out.push(...(await block(n, ctx)));
    return out;
  };

  let orderedInstance = 0;

  const block = async (n: JSONContent, ctx: Ctx): Promise<Block[]> => {
    const children = n.content ?? [];
    const align = ALIGN[String(n.attrs?.textAlign ?? "")];
    switch (n.type) {
      case "heading":
        return [new d.Paragraph({ heading: HEADINGS[Number(n.attrs?.level ?? 1) - 1], alignment: align, children: await inlines(children) })];
      case "paragraph":
        return [
          new d.Paragraph({
            alignment: align,
            children: await inlines(children),
            indent: ctx.quote ? { left: 720 } : undefined,
            border: ctx.quote ? { left: { style: d.BorderStyle.SINGLE, size: 12, color: "0B6B69", space: 12 } } : undefined,
          }),
        ];
      case "blockquote":
        return blocks(children, { ...ctx, quote: true });
      case "codeBlock":
        return textOf(n)
          .split("\n")
          .map(
            (line) =>
              new d.Paragraph({
                shading: { type: d.ShadingType.CLEAR, fill: "F5F7F8", color: "auto" },
                children: [new d.TextRun({ text: line || " ", font: "Courier New", size: 20 })],
              }),
          );
      case "horizontalRule":
        return [new d.Paragraph({ border: { bottom: { style: d.BorderStyle.SINGLE, size: 6, color: "C3CBD3", space: 4 } }, children: [] })];
      case "image": {
        const img = await imageRun(String(n.attrs?.src ?? ""));
        return img ? [new d.Paragraph({ children: [img] })] : [];
      }
      case "bulletList":
      case "orderedList":
      case "taskList": {
        const list = n.type === "bulletList" ? "bullet" : n.type === "orderedList" ? "ordered" : "task";
        const level = ctx.list ? (ctx.level ?? 0) + 1 : 0;
        const instance = list === "ordered" ? ++orderedInstance : ctx.instance;
        const out: Block[] = [];
        for (const item of children) {
          const [first, ...rest] = item.content ?? [];
          const prefix = list === "task" ? [new d.TextRun({ text: item.attrs?.checked ? "☑ " : "☐ " })] : [];
          out.push(
            new d.Paragraph({
              bullet: list === "bullet" ? { level } : undefined,
              numbering: list === "ordered" ? { reference: "ordered", level, instance } : undefined,
              indent: list === "task" ? { left: 360 * (level + 1) } : undefined,
              children: [...prefix, ...(await inlines(first?.content ?? []))],
            }),
          );
          out.push(...(await blocks(rest, { level, list, instance })));
        }
        return out;
      }
      case "table": {
        const rows = [];
        for (const row of children) {
          const cells = [];
          for (const cell of row.content ?? []) {
            const content = await blocks(cell.content ?? []);
            cells.push(
              new d.TableCell({
                children: content.length ? content : [new d.Paragraph("")],
                columnSpan: Number(cell.attrs?.colspan ?? 1),
                rowSpan: Number(cell.attrs?.rowspan ?? 1),
                shading: cell.type === "tableHeader" ? { type: d.ShadingType.CLEAR, fill: "F5F7F8", color: "auto" } : undefined,
              }),
            );
          }
          rows.push(new d.TableRow({ children: cells }));
        }
        return [new d.Table({ rows, width: { size: 100, type: d.WidthType.PERCENTAGE } }), new d.Paragraph("")];
      }
      default:
        return children.length ? [new d.Paragraph({ children: await inlines(children) })] : [];
    }
  };

  const body = await blocks(doc.content ?? []);
  const file = new d.Document({
    creator: "CoWrite",
    title: title || "Untitled",
    styles: { default: { document: { run: { font: "Georgia", size: 24 } } } },
    numbering: {
      config: [
        {
          reference: "ordered",
          levels: [0, 1, 2, 3, 4].map((level) => ({
            level,
            format: [d.LevelFormat.DECIMAL, d.LevelFormat.LOWER_LETTER, d.LevelFormat.LOWER_ROMAN][level % 3]!,
            text: `%${level + 1}.`,
            alignment: d.AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children: [new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [new d.TextRun(title || "Untitled")] }), ...body] }],
  });
  return d.Packer.toBlob(file);
}
