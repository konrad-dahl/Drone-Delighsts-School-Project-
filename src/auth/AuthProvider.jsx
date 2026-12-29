// The app's sign-in: the Clerk kit's provider, with Clerk's own widgets in the language of the page. Mounting that
// provider is what loads Clerk's script, so it is mounted only on the sign-in page and for a browser that is signed in.
// Once mounted it stays until the document is left: a loaded script cannot be taken back.
import { useState } from "react";
import { AppAuthProvider, useAppAuth as useKitAuth } from "@konrad-dahl/clerk-kit/react";
import { withSwedishGaps } from "@konrad-dahl/clerk-kit/localization";
import { svSE } from "@clerk/localizations";
import { API_BASE } from "../api/base";
import { routes } from "../site/routes";
import { AUTH_MODE, IS_DEMO } from "./mode";
import { clearDemoUser } from "./demo";
import { AppAuthContext, ClerkLoadedContext, SIGNED_OUT } from "./appAuth";
import { hasSession } from "./session";

// Clerk's Swedish package leaves some strings in English (the sign-in card's heading, the verification step); the kit fills them.
const localization = { en: undefined, sv: withSwedishGaps(svSE) };

/** Passes the kit's auth object on to the app. */
const FromKit = (/** @type {{ children: import("react").ReactNode }} */ { children }) => (
  <AppAuthContext.Provider value={useKitAuth()}>{children}</AppAuthContext.Provider>
);

/**
 * @type {import("react").FC<{ lang: import("../i18n/dictionary").Lang, signInPage: boolean,
 *   children: import("react").ReactNode }>}
 */
const AuthProvider = ({ lang, signInPage, children }) => {
  const [mounted, setMounted] = useState(false);
  // The demo sign-in has no Clerk to hold back. The cookie is read again on every change of page, so a sign-in made
  // in another tab is picked up by the next one.
  const needed = IS_DEMO || mounted || signInPage || hasSession(document.cookie);
  if (needed && !mounted) setMounted(true);

  if (!needed) {
    return <AppAuthContext.Provider value={SIGNED_OUT}>{children}</AppAuthContext.Provider>;
  }
  return (
    <AppAuthProvider
      mode={AUTH_MODE}
      publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY}
      meUrl={`${API_BASE}/users/me`}
      // Where a sign-out ends, from the avatar menu and from the pages alike: the home page of the chosen language.
      // Clerk takes new options in when the localization changes, which it does with the language.
      clerkProps={{ localization: localization[lang], afterSignOutUrl: routes[lang].home }}
      onDemoSignOut={clearDemoUser}
    >
      <ClerkLoadedContext.Provider value={!IS_DEMO}>
        <FromKit>{children}</FromKit>
      </ClerkLoadedContext.Provider>
    </AppAuthProvider>
  );
};

export default AuthProvider;
