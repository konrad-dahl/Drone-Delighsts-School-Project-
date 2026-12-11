// The API sits under one prefix: /api in production, and in `npm run dev` through the proxy in vite.config.ts.
export const API_BASE = import.meta.env.VITE_API_URL || "/api";

/** An Error for a response that was not ok. `status` is the HTTP status; `fields` holds the API's per-field reasons for a 400. */
export async function apiError(response, what) {
  const error = new Error(`${what} failed with status ${response.status}`);
  error.status = response.status;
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
