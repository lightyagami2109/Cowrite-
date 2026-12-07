import { Mark, mergeAttributes } from "@tiptap/react";

export const COMMENT_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;

/**
 * Highlights commented text. The mark only stores the thread id; the
 * thread itself lives in the shared Yjs map "comments".
 * excludes: "" lets comments overlap.
 */
export const CommentMark = Mark.create({
  name: "comment",
  inclusive: false,
  excludes: "",

  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-comment-id"),
        renderHTML: (attrs) =>
          typeof attrs.commentId === "string" && COMMENT_ID_RE.test(attrs.commentId)
            ? { "data-comment-id": attrs.commentId }
            : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-comment-id]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "comment-mark" }), 0];
  },
});
