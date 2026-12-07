/**
 * Text and highlight colours are stored in the document as CSS variables
 * (e.g. "var(--tc-red)"), so they adapt to light and dark mode. Exports
 * (Word, HTML) swap them for the fixed hex value below.
 */
export type Swatch = { name: string; value: string; hex: string };

export const TEXT_COLORS: Swatch[] = [
  { name: "Gray", value: "var(--tc-gray)", hex: "#6b7280" },
  { name: "Brown", value: "var(--tc-brown)", hex: "#8a5a3c" },
  { name: "Red", value: "var(--tc-red)", hex: "#c2362f" },
  { name: "Orange", value: "var(--tc-orange)", hex: "#c25a0a" },
  { name: "Green", value: "var(--tc-green)", hex: "#2f7d3b" },
  { name: "Teal", value: "var(--tc-teal)", hex: "#0b6b69" },
  { name: "Blue", value: "var(--tc-blue)", hex: "#1f5fbf" },
  { name: "Purple", value: "var(--tc-purple)", hex: "#7343b5" },
  { name: "Pink", value: "var(--tc-pink)", hex: "#b8326f" },
];

export const HIGHLIGHT_COLORS: Swatch[] = [
  { name: "Yellow", value: "var(--hl-yellow)", hex: "#fde68a" },
  { name: "Green", value: "var(--hl-green)", hex: "#bbf7d0" },
  { name: "Blue", value: "var(--hl-blue)", hex: "#bfdbfe" },
  { name: "Purple", value: "var(--hl-purple)", hex: "#ddd6fe" },
  { name: "Pink", value: "var(--hl-pink)", hex: "#fbcfe8" },
  { name: "Orange", value: "var(--hl-orange)", hex: "#fed7aa" },
  { name: "Gray", value: "var(--hl-gray)", hex: "#e5e7eb" },
];

export const FONTS = [
  { name: "Serif", value: null, css: "var(--font-serif)", docx: "Georgia" },
  { name: "Sans serif", value: "var(--font-sans)", css: "var(--font-sans)", docx: "Arial" },
  { name: "Monospace", value: "ui-monospace, Menlo, monospace", css: "ui-monospace, Menlo, monospace", docx: "Courier New" },
] as const;

const ALL = [...TEXT_COLORS, ...HIGHLIGHT_COLORS];

/** var(--tc-red) -> #c2362f, for exports that cannot use CSS variables. */
export function toHex(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = ALL.find((s) => s.value === value);
  if (match) return match.hex;
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : null;
}
