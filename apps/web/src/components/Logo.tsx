/**
 * CoWrite mark: two text cursors side by side, one in teal ink and one in
 * highlighter yellow. Two people, writing in the same place.
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="8" className="fill-accent" />
      <rect x="10" y="8" width="3" height="16" rx="1.5" className="fill-accent-on" />
      <rect x="18" y="11" width="3" height="13" rx="1.5" fill="#f2c53d" />
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark size={size} />
      <span className="text-[15px] font-semibold tracking-tight text-ink">CoWrite</span>
    </span>
  );
}
