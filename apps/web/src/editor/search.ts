import { Extension } from "@tiptap/react";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";

export type Match = { from: number; to: number };
type SearchState = { query: string; caseSensitive: boolean; matches: Match[]; current: number };

export const searchKey = new PluginKey<SearchState>("cowriteSearch");

declare module "@tiptap/react" {
  interface Commands<ReturnType> {
    search: {
      setSearch: (query: string, caseSensitive?: boolean) => ReturnType;
      nextMatch: () => ReturnType;
      previousMatch: () => ReturnType;
      replaceCurrent: (replacement: string) => ReturnType;
      replaceAll: (replacement: string) => ReturnType;
      clearSearch: () => ReturnType;
    };
  }
}

/** Finds every match, including ones that run across bold/italic boundaries. */
export function findMatches(doc: PMNode, query: string, caseSensitive: boolean): Match[] {
  if (!query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    const positions: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) positions.push(start + i);
        text += child.text;
      } else {
        positions.push(start);
        text += "￼"; // images, line breaks: never part of a match
      }
    });
    const haystack = caseSensitive ? text : text.toLowerCase();
    let index = haystack.indexOf(needle);
    while (index !== -1) {
      matches.push({ from: positions[index]!, to: positions[index + needle.length - 1]! + 1 });
      index = haystack.indexOf(needle, index + Math.max(needle.length, 1));
    }
    return false;
  });
  return matches;
}

const empty: SearchState = { query: "", caseSensitive: false, matches: [], current: 0 };

function select(tr: Transaction, match: Match | undefined) {
  if (match) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to)).scrollIntoView();
  return tr;
}

/** Find and replace: highlights every match, the current one more strongly. */
export const Search = Extension.create({
  name: "search",

  addCommands() {
    const meta = (tr: Transaction, value: Partial<SearchState>) => tr.setMeta(searchKey, value);
    const current = (state: EditorState) => searchKey.getState(state) ?? empty;
    return {
      setSearch:
        (query, caseSensitive = false) =>
        ({ tr, state, dispatch }) => {
          const matches = findMatches(state.doc, query, caseSensitive);
          // Start at the first match after the cursor, like other editors.
          const after = matches.findIndex((m) => m.from >= state.selection.from);
          const index = after === -1 ? 0 : after;
          if (dispatch) select(meta(tr, { query, caseSensitive, matches, current: index }), matches[index]);
          return true;
        },
      nextMatch:
        () =>
        ({ tr, state, dispatch }) => {
          const s = current(state);
          if (!s.matches.length) return false;
          const index = (s.current + 1) % s.matches.length;
          if (dispatch) select(meta(tr, { current: index }), s.matches[index]);
          return true;
        },
      previousMatch:
        () =>
        ({ tr, state, dispatch }) => {
          const s = current(state);
          if (!s.matches.length) return false;
          const index = (s.current - 1 + s.matches.length) % s.matches.length;
          if (dispatch) select(meta(tr, { current: index }), s.matches[index]);
          return true;
        },
      replaceCurrent:
        (replacement) =>
        ({ tr, state, dispatch }) => {
          const s = current(state);
          const match = s.matches[s.current];
          if (!match) return false;
          if (dispatch) tr.insertText(replacement, match.from, match.to);
          return true;
        },
      replaceAll:
        (replacement) =>
        ({ tr, state, dispatch }) => {
          const s = current(state);
          if (!s.matches.length) return false;
          if (dispatch) {
            // Back to front, so earlier positions stay valid.
            for (const m of [...s.matches].reverse()) tr.insertText(replacement, m.from, m.to);
          }
          return true;
        },
      clearSearch:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) meta(tr, { ...empty });
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<SearchState>({
        key: searchKey,
        state: {
          init: () => empty,
          apply(tr, prev, _old, state) {
            const update = tr.getMeta(searchKey) as Partial<SearchState> | undefined;
            const next = { ...prev, ...update };
            // Text changed (typing, replace, someone else's edit): find again.
            if (tr.docChanged && next.query && !update?.matches) {
              next.matches = findMatches(state.doc, next.query, next.caseSensitive);
              next.current = Math.min(next.current, Math.max(next.matches.length - 1, 0));
            }
            return next;
          },
        },
        props: {
          decorations(state) {
            const s = searchKey.getState(state);
            if (!s?.query || !s.matches.length) return DecorationSet.empty;
            return DecorationSet.create(
              state.doc,
              s.matches.map((m, i) =>
                Decoration.inline(m.from, m.to, { class: i === s.current ? "search-match search-match--current" : "search-match" }),
              ),
            );
          },
        },
      }),
    ];
  },
});
