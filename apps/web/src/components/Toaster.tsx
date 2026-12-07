import { useSyncExternalStore } from "react";
import { Check, CircleAlert } from "lucide-react";

type Toast = { id: number; message: string; kind: "success" | "error" };

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Short confirmation after an action, e.g. toast("Link copied"). */
export function toast(message: string, kind: Toast["kind"] = "success") {
  const id = nextId++;
  toasts = [...toasts.slice(-2), { id, message, kind }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, kind === "error" ? 5000 : 2600);
}

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => toasts,
  );
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[70] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite" data-print-hide>
      {list.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className="pointer-events-auto flex items-center gap-2 rounded-xl bg-ink px-3.5 py-2.5 text-sm font-medium text-surface shadow-pop"
        >
          {t.kind === "success" ? (
            <Check size={16} className="text-accent-soft" />
          ) : (
            <CircleAlert size={16} className="text-danger-soft" />
          )}
          {t.message}
        </div>
      ))}
    </div>
  );
}
