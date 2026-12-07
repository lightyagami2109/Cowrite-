import type { ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./ui";

/** Right-hand panel (comments, history). Full screen on phones. */
export function SidePanel({
  title,
  onClose,
  actions,
  children,
}: {
  title: string;
  onClose: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      data-print-hide
      className="fixed inset-0 z-30 flex flex-col bg-surface md:static md:z-auto md:w-[22rem] md:shrink-0 md:border-l md:border-line"
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line pl-4 pr-2">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <div className="flex items-center gap-1">
          {actions}
          <IconButton label={`Close ${title.toLowerCase()}`} onClick={onClose} tipSide="left">
            <X size={18} />
          </IconButton>
        </div>
      </div>
      {children}
    </aside>
  );
}
