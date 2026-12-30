// How often one address, and one signed-in person, may ask. The counts live in memory and start over every window, so
// no timer is needed and an address is held for no longer than that while requests keep coming.
import { performance } from "node:perf_hooks";
import { isIPv6 } from "node:net";

export const WINDOW_MS = 60_000;
/** Several people can share an address, so it may ask for more than one person may. */
export const PER_ADDRESS = 300;
export const PER_PERSON = 120;

/**
 * A count per key in fixed windows.
 *
 * @param {object} options
 * @param {number} options.limit  how many requests one key gets in a window
 * @param {number} [options.windowMs]
 * @param {() => number} [options.now]  milliseconds that only move forward (tests)
 * @returns {(key: string) => number}  counts one request: 0 when it may pass, else the seconds until it may
 */
export function createRateLimit({ limit, windowMs = WINDOW_MS, now = () => performance.now() }) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  let ends = 0;
  return (key) => {
    const at = now();
    if (at >= ends) {
      counts.clear();
      ends = at + windowMs;
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count > limit ? Math.max(1, Math.ceil((ends - at) / 1000)) : 0;
  };
}

/** One connection's IPv6 addresses share their first four groups, and a caller can use any of them. */
function network(/** @type {string} */ address) {
  const [head, tail] = address.split("%")[0].split("::");
  const before = head ? head.split(":") : [];
  const after = tail ? tail.split(":") : [];
  const groups = tail === undefined ? before : [...before, ...Array(Math.max(0, 8 - before.length - after.length)).fill("0"), ...after];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}

/**
 * Who is asking. The API is reached only through the reverse proxy, which puts the address it was called from last in
 * X-Forwarded-For; what a caller wrote there before that is not believed. Without the header it is the connection's own.
 *
 * @param {import("node:http").IncomingMessage} req
 */
export function clientAddress(req) {
  const forwarded = req.headers["x-forwarded-for"];
  const last = typeof forwarded === "string" ? forwarded.split(",").at(-1)?.trim() : undefined;
  const address = (last || req.socket.remoteAddress || "unknown").replace(/^::ffff:(?=\d+\.)/i, "");
  return isIPv6(address) ? network(address) : address;
}
