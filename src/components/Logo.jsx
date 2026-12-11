// The brand mark, cut for header size: a coral disc with a top-down drone in the
// ink colour. The full badge (drone, wordmark and ring) turns to mush at 40 px, so
// this keeps one shape with thick strokes. It reads its colours from the theme
// tokens, so light and dark both stay legible (ink on coral is 6.5:1).
export default function Logo({ size = 40 }) {
  return (
    <svg
      className="brand-mark"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="24" cy="24" r="24" fill="var(--accent)" />
      <g stroke="var(--accent-ink)" strokeLinecap="round" fill="none">
        <path d="M15.5 15.5 32.5 32.5M32.5 15.5 15.5 32.5" strokeWidth="3.4" />
        <g strokeWidth="3">
          <circle cx="13" cy="13" r="5.6" />
          <circle cx="35" cy="13" r="5.6" />
          <circle cx="13" cy="35" r="5.6" />
          <circle cx="35" cy="35" r="5.6" />
        </g>
      </g>
      <circle cx="24" cy="24" r="5.4" fill="var(--accent-ink)" />
      <circle cx="24" cy="24" r="1.9" fill="var(--sun)" />
    </svg>
  );
}
