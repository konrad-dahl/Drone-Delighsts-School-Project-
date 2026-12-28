// The API sits under one prefix: /api in production, and in `npm run dev` through the proxy in vite.config.ts.
export const API_BASE = import.meta.env.VITE_API_URL || "/api";

/** The `authFetch` of useAppAuth(): a fetch that carries the session. */
/** @typedef {import("@konrad-dahl/clerk-kit/react").FetchLike} AuthFetch */

/** How long the API has to answer a checkout before it counts as not answering. */
export const ANSWER_TIMEOUT_MS = 10_000;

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
 * True when a failed call means that ordering is down: no connection, no answer in time, or a 5xx from the API or from
 * the proxy in front of it. A `server_error` is the API answering that this one request went wrong.
 *
 * @param {unknown} error
 */
export const isNoAnswer = (error) => !(error instanceof ApiError) || (error.status >= 500 && error.code !== "server_error");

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
