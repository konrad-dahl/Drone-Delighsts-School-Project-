// The API sits under one prefix: /api in production, and in `npm run dev` through the proxy in vite.config.ts.
export const API_BASE = import.meta.env.VITE_API_URL || "/api";

/** The `authFetch` of useAppAuth(): a fetch that carries the session. */
/** @typedef {import("@konrad-dahl/clerk-kit/react").FetchLike} AuthFetch */

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {number} status  the HTTP status
   */
  constructor(message, status) {
    super(message);
    this.status = status;
    /** @type {string | undefined} */
    this.code = undefined;
    /** @type {Record<string, string> | undefined} the API's per-field reasons for a 400 */
    this.fields = undefined;
  }
}

/**
 * The ApiError for a response that was not ok.
 *
 * @param {Response} response
 * @param {string} what
 */
export async function apiError(response, what) {
  const error = new ApiError(`${what} failed with status ${response.status}`, response.status);
  try {
    const body = await response.json();
    error.code = body?.error;
    error.fields = body?.fields;
  } catch {
    // an answer without a JSON body
  }
  return error;
}

/** The headers of a request that carries a JSON body. */
export const JSON_HEADERS = { "Content-Type": "application/json", Accept: "application/json" };
