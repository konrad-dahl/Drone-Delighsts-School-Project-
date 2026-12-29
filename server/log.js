// What the log says about an error nobody expected. The log takes no personal data, so what looks like an address, a
// number or a key is left out of the error's own message.

const HIDDEN = [
  /[^\s@"'()]+@[^\s@"'()]+\.[A-Za-z]{2,}/g, // e-mail addresses
  /\b(?=[A-Za-z0-9_.-]*\d)[A-Za-z0-9_.-]{24,}/g, // keys and tokens
  /\+?\d(?:[ -]?\d){3,}/g, // phone, card and postal numbers
];
const MESSAGE_LIMIT = 200;
const FRAMES = 3;

/**
 * One line: the error's name and code, what it said, and the places it was thrown through.
 *
 * @param {unknown} error
 */
export function describeError(error) {
  if (!(error instanceof Error)) return "error";
  const code = "code" in error && typeof error.code === "string" ? ` ${error.code}` : "";
  const message = HIDDEN.reduce((text, pattern) => text.replace(pattern, "…"), error.message.replace(/\s+/g, " "))
    .trim()
    .slice(0, MESSAGE_LIMIT);
  // The stack starts with the message, which may hold anything, so the places are read from after it.
  const stack = error.stack ?? "";
  const after = stack.indexOf(error.message) + error.message.length;
  const at = stack
    .slice(after)
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .slice(0, FRAMES)
    // The file's name and position are enough; the folders above it say nothing.
    .map((line) => line.trim().slice(3).replace(/(?:file:\/\/)?(?:\/[^\s/():]+)*\/(?=[^\s/]+:\d+:\d+)/, ""));
  return `${error.name}${code}: ${message}${at.length > 0 ? ` (at ${at.join(" < ")})` : ""}`;
}
