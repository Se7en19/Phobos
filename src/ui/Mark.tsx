// Marca de Phobos: arco del planeta, órbita y luna (tal cual Stitch).
export function Mark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M 4 19 A 10 10 0 0 1 19 4" stroke="var(--border-strong)" strokeWidth="1.5" strokeLinecap="round" />
      <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-28 12 12)" stroke="var(--accent)" strokeWidth="1.25" />
      <path d="M 17 5 L 20 6 L 20 9 L 17 10 L 15 8 Z" fill="var(--accent)" />
    </svg>
  );
}

export function SplashMark() {
  return (
    <svg width="112" height="112" viewBox="0 0 112 112" fill="none" aria-label="Phobos mark">
      <path d="M 20 86 A 42 42 0 0 1 86 20" stroke="var(--border-strong)" strokeWidth="1.5" strokeLinecap="round" />
      <ellipse cx="56" cy="56" rx="44" ry="18" transform="rotate(-28 56 56)" stroke="var(--accent)" strokeWidth="1.25" className="anim-orbit" />
      <g className="anim-moon">
        <path d="M 84 26 L 92 28 L 95 34 L 91 39 L 83 37 L 80 31 Z" fill="var(--accent)" />
      </g>
    </svg>
  );
}
