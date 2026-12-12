// The brand mark: a food dome with a rotor hovering above it. The dome takes the
// accent colour and every other shape is line work in the page ink, so the same
// drawing holds in the light and the dark theme with no colour of its own. The
// shapes sit on a 32 x 32 grid and stay readable down to 24 px. The favicon
// (public/favicon.svg) is this drawing cut again for 16 px, on whole pixels.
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
      {/* The rotor: the blur of two blades, wider than the dome it lifts. */}
      <path d="M1.5 6Q16 3.2 30.5 6Q16 8.8 1.5 6Z" fill="currentColor" />
      {/* The dome, with its knob. */}
      <path d="M4.4 25.2V24.8a11.6 11.6 0 0 1 23.2 0V25.2Z" fill="var(--accent)" />
      <circle cx="16" cy="12.4" r="1.7" fill="currentColor" />
      {/* The tray under the dome. */}
      <path d="M4.2 26.3H27.8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}
