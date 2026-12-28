// Pages that need a signed-in person: an anonymous visitor goes to the login page and comes back to `from` afterwards.
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAppAuth } from "@konrad-dahl/clerk-kit/react";
import { routes } from "../site/routes";

/**
 * @param {"en" | "sv"} lang
 * @param {"checkout" | "profile"} from  the route key the login page returns to
 * @param {boolean} [enabled]  false switches the redirect off, for a page that is meant to outlive the session
 * @returns {import("@konrad-dahl/clerk-kit/react").AppAuth<import("../../server/data.js").PublicUser>}
 *   the kit's auth object: status ("loading" | "signedOut" | "signedIn"), user, authFetch, refresh, signOut
 */
export function useRequireAuth(lang, from, enabled = true) {
  const auth = /** @type {ReturnType<typeof useRequireAuth>} */ (useAppAuth());
  const navigate = useNavigate();
  const { status } = auth;

  useEffect(() => {
    if (enabled && status === "signedOut") navigate(routes[lang].login, { state: { from }, replace: true });
  }, [enabled, status, navigate, lang, from]);

  return auth;
}
