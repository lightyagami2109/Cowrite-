import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Check, Unlink } from "lucide-react";

export function normalizeUrl(raw: string): string | null {
  const url = raw.trim();
  if (!url) return null;
  if (/^(https?:|mailto:|tel:)/i.test(url)) return url;
  if (/^[\w-]+(\.[\w-]+)+/.test(url)) return `https://${url}`;
  return null;
}

/** Small form to add, change or remove the link on the selection. */
export function LinkEditor({ editor, onDone, dark = false }: { editor: Editor; onDone: () => void; dark?: boolean }) {
  const current = (editor.getAttributes("link").href as string | undefined) ?? "";
  const [value, setValue] = useState(current);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const apply = () => {
    const href = normalizeUrl(value);
    if (!href) return setError(true);
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    onDone();
  };
  const remove = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onDone();
  };

  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <input
        ref={input}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(false);
        }}
        onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), onDone(), editor.commands.focus())}
        placeholder="Paste or type a link"
        aria-label="Link address"
        aria-invalid={error}
        className={`h-8 w-60 rounded-md px-2 text-[13px] outline-none ${
          dark
            ? "bg-white/10 text-white placeholder:text-white/50 aria-invalid:ring-2 aria-invalid:ring-red-400"
            : "border border-line-strong bg-surface text-ink placeholder:text-ink-3 focus:border-accent aria-invalid:border-danger"
        }`}
      />
      <button
        type="submit"
        aria-label="Apply link"
        title="Apply link"
        className={`flex h-8 w-8 items-center justify-center rounded-md ${dark ? "text-white hover:bg-white/10" : "text-accent hover:bg-raised"}`}
      >
        <Check size={16} />
      </button>
      {current && (
        <button
          type="button"
          onClick={remove}
          aria-label="Remove link"
          title="Remove link"
          className={`flex h-8 w-8 items-center justify-center rounded-md ${dark ? "text-white/80 hover:bg-white/10" : "text-ink-2 hover:bg-raised"}`}
        >
          <Unlink size={16} />
        </button>
      )}
    </form>
  );
}
