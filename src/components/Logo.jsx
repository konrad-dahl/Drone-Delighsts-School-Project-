// The brand mark: a plate with a drone riding its flight ring. The plate takes the
// accent colour and the ring and the drone are line work in the page ink, so the
// same drawing holds in the light and the dark theme with no colour of its own.
// The ring opens where the drone sits. The shapes sit on a 32 x 32 grid and stay
// readable down to 24 px. The favicon (public/favicon.svg) is this drawing cut
// again for 16 px, with a heavier ring.
export default function Logo({ size = 40 }) {
  return (
    <svg
      className="brand-mark"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      {/* The plate. */}
      <circle cx="16" cy="16" r="8.2" fill="var(--accent)" />
      {/* The flight ring, open at the upper right. */}
      <path d="M21.41 4.4A12.8 12.8 0 1 0 27.6 10.59" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      {/* The drone, in the opening. */}
      <circle cx="25.05" cy="6.95" r="2.9" fill="currentColor" />
    </svg>
  );
}
