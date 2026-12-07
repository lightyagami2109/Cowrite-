import type { ConnectionStatus } from "../hooks/useCollaboration";

/**
 * synced = this page has synced with the server at least once.
 * localReady = the offline copy from IndexedDB is loaded.
 */
type Props = { status: ConnectionStatus; synced: boolean; localReady: boolean };

export function ConnectionBadge({ status, synced, localReady }: Props) {
  let s = { dot: "bg-warn animate-pulse", text: "text-warn", label: "Connecting", tip: "Connecting to the server" };
  if (status === "connected" && synced) {
    s = { dot: "bg-accent", text: "text-accent", label: "Live", tip: "Connected. Changes are saved as you type." };
  } else if (synced || (localReady && status === "disconnected")) {
    s = {
      dot: "bg-ink-3",
      text: "text-ink-2",
      label: "Offline",
      tip: "Keep writing: changes are saved on this device\nand sync when you reconnect.",
    };
  } else if (localReady) {
    s = { ...s, tip: "Showing the copy saved on this device" };
  }
  return (
    <span
      role="status"
      aria-label={s.label}
      data-tip={s.tip}
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ${s.text}`}
    >
      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden />
      <span className="hidden sm:inline">{s.label}</span>
    </span>
  );
}
