// The app's own view of who is signed in. It is the Clerk kit's auth object where the kit's provider is mounted, and a
// signed-out one where Clerk is not loaded (see AuthProvider), so a page asks the same way in both.
import { createContext, useContext } from "react";
import { createAuthFetch } from "@konrad-dahl/clerk-kit/react";

/** @template U @typedef {import("@konrad-dahl/clerk-kit/react").AppAuth<U>} AppAuth */

/** @type {AppAuth<never>} */
export const SIGNED_OUT = {
  status: "signedOut",
  user: null,
  isDemo: false,
  authFetch: createAuthFetch(async () => null),
  refresh: async () => {},
  signOut: async () => {},
};

export const AppAuthContext = createContext(/** @type {AppAuth<any> | null} */ (null));

/** True under Clerk's provider, where Clerk's own components and hooks can be used. */
export const ClerkLoadedContext = createContext(false);

/**
 * @template U
 * @returns {AppAuth<U>}
 */
export function useAppAuth() {
  const value = useContext(AppAuthContext);
  if (!value) throw new Error("useAppAuth must be used under AuthProvider");
  return value;
}
