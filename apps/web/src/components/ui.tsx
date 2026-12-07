import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { initials } from "../lib/format";

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-on hover:bg-accent-hover",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-raised",
  ghost: "text-ink-2 hover:bg-raised hover:text-ink",
  danger: "text-danger hover:bg-danger-soft",
};

const SIZES: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[13px] gap-1.5",
  md: "h-8 px-3 text-sm gap-1.5",
  lg: "h-10 px-4 text-sm gap-2",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", className = "", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      {...props}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
    />
  );
});

/** Square icon button. `label` is both the accessible name and the tooltip. */
export function IconButton({
  label,
  shortcut,
  active,
  tipSide,
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  shortcut?: string;
  active?: boolean;
  tipSide?: "left";
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-tip={shortcut ? `${label}   ${shortcut}` : label}
      data-tip-side={tipSide}
      {...props}
      className={`inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg px-1.5 transition-colors disabled:pointer-events-none disabled:opacity-40 ${
        active ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-raised hover:text-ink"
      } ${className}`}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Form fields                                                         */
/* ------------------------------------------------------------------ */

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(
  { className = "", ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      {...props}
      className={`h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent focus:ring-3 focus:ring-accent/15 focus-visible:outline-none aria-invalid:border-danger ${className}`}
    />
  );
});

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-[13px] text-danger">
      {children}
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

export function Avatar({ name, color, size = 28, ring }: { name: string; color: string; size?: number; ring?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${
        ring ? "ring-2 ring-surface" : ""
      }`}
      style={{ backgroundColor: color, width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

const ROLE_LABEL = { owner: "Owner", editor: "Can edit", viewer: "Can view" } as const;

export function RoleBadge({ role }: { role: keyof typeof ROLE_LABEL }) {
  const style =
    role === "owner"
      ? "bg-ink text-surface"
      : role === "editor"
        ? "bg-accent-soft text-accent"
        : "bg-raised text-ink-2 ring-1 ring-line";
  return <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${style}`}>{ROLE_LABEL[role]}</span>;
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm text-ink-3" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden />
      {label}
    </div>
  );
}

export const Skeleton = ({ className = "" }: { className?: string }) => (
  <span className={`skeleton block ${className}`} aria-hidden />
);

/* ------------------------------------------------------------------ */
/* Overlays                                                            */
/* ------------------------------------------------------------------ */

/** Accessible modal: closes on Escape and backdrop click, returns focus when closed. */
export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/25 p-4 pt-[8vh]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      data-print-hide
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`w-full rounded-2xl border border-line bg-surface shadow-pop outline-none ${wide ? "max-w-3xl" : "max-w-[30rem]"}`}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-ink-2">{description}</p>}
          </div>
          <IconButton label="Close" onClick={onClose} className="-mr-2 -mt-1">
            <X size={18} />
          </IconButton>
        </div>
        <div className="px-6 pb-6 pt-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

/** Dropdown menu that closes on outside click, Escape, or picking an item. */
export function Menu({
  trigger,
  label,
  children,
  align = "right",
  tip,
}: {
  trigger: ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  tip?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Contents are only mounted while open (fresh state each time, nothing hidden grabs focus).
  const [open, setOpen] = useState(false);
  const close = () => ref.current?.removeAttribute("open");
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <details ref={ref} className="group relative" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary
        aria-label={label}
        data-tip={tip}
        data-tip-side={align === "right" ? "left" : undefined}
        className="flex cursor-pointer list-none items-center rounded-lg [&::-webkit-details-marker]:hidden"
      >
        {trigger}
      </summary>
      <div
        role="menu"
        className={`absolute z-40 mt-1.5 min-w-52 rounded-xl border border-line bg-surface p-1 shadow-pop ${
          align === "right" ? "right-0" : "left-0"
        }`}
      >
        {open && children(close)}
      </div>
    </details>
  );
}

export function MenuItem({
  onClick,
  children,
  icon,
  hint,
  danger,
}: {
  onClick: () => void;
  children: ReactNode;
  icon?: ReactNode;
  hint?: string;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm ${
        danger ? "text-danger hover:bg-danger-soft" : "text-ink hover:bg-raised"
      }`}
    >
      {icon && <span className={danger ? "" : "text-ink-3"}>{icon}</span>}
      <span className="flex-1">{children}</span>
      {hint && <span className="text-xs text-ink-3">{hint}</span>}
    </button>
  );
}

export const MenuSeparator = () => <div className="my-1 h-px bg-line" role="separator" />;

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line bg-raised px-1 font-sans text-[11px] font-medium text-ink-3">
      {children}
    </kbd>
  );
}
