import type { Peer } from "../hooks/usePresence";
import { Avatar } from "./ui";

const MAX_SHOWN = 4;

/** Everyone in the document right now, as overlapping avatars with name tooltips. */
export function PresenceAvatars({ peers }: { peers: Peer[] }) {
  const shown = peers.slice(0, MAX_SHOWN);
  const extra = peers.length - shown.length;
  return (
    <div className="hidden items-center sm:flex" aria-label={`${peers.length} people in this document`} role="group">
      {shown.map((p) => (
        <span key={p.clientId} className="-ml-1.5 first:ml-0" data-tip={p.isSelf ? `${p.name} (you)` : p.name}>
          <Avatar name={p.name} color={p.color} size={28} ring />
        </span>
      ))}
      {extra > 0 && (
        <span
          className="-ml-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-raised text-[11px] font-semibold text-ink-2 ring-2 ring-surface"
          data-tip={peers.slice(MAX_SHOWN).map((p) => p.name).join("\n")}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}
