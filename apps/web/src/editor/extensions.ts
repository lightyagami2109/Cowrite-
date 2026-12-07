import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import { Color, FontFamily, TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import Typography from "@tiptap/extension-typography";
import type * as Y from "yjs";
import { YKeys } from "@cowrite/shared";
import { CommentMark } from "./comment-mark";

/**
 * Everything that can be in a document. Shared by the live editor and the
 * read-only version preview, so old versions always render.
 */
export function baseExtensions(doc: Y.Doc) {
  return [
    // Yjs keeps its own undo history per user, so turn off Tiptap's.
    StarterKit.configure({
      undoRedo: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      heading: { levels: [1, 2, 3] },
    }),
    Collaboration.configure({ document: doc, field: YKeys.content }),
    TextStyle,
    Color,
    FontFamily,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Subscript,
    Superscript,
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: true, lastColumnResizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Image.configure({ inline: false, allowBase64: false }),
    // Smart quotes, em dashes, ellipses and arrows as you type.
    Typography,
    CommentMark,
  ];
}
