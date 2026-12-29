// What the API makes of the session Clerk holds. The login page says that a sign-in was refused only when the API has
// said so: however long it takes to answer, waiting is not a refusal, and neither is an API that cannot be reached.
import { loadAppUser } from "@konrad-dahl/clerk-kit/react";
import { ANSWER_TIMEOUT_MS } from "../api/base";

/**
 * @param {import("../api/base").AuthFetch} authFetch
 * @param {string} meUrl
 * @returns {Promise<"linked" | "refused" | "failed">}  `refused` is a 401 or 403; `failed` is no answer to go by
 */
export async function signInAnswer(authFetch, meUrl) {
  try {
    const answer = await loadAppUser(
      (input, init) => authFetch(input, { ...init, signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) }),
      meUrl,
    );
    return answer.status === "signedIn" ? "linked" : "refused";
  } catch {
    return "failed";
  }
}
