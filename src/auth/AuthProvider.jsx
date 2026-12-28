// The app's sign-in: the Clerk kit's provider, with Clerk's own widgets in the language of the page.
import { AppAuthProvider } from "@konrad-dahl/clerk-kit/react";
import { withSwedishGaps } from "@konrad-dahl/clerk-kit/localization";
import { svSE } from "@clerk/localizations";
import { API_BASE } from "../api/base";
import { AUTH_MODE } from "./mode";
import { clearDemoUser } from "./demo";

// Clerk's Swedish package leaves some strings in English (the sign-in card's heading, the verification step); the kit fills them.
const localization = { en: undefined, sv: withSwedishGaps(svSE) };

/** @type {import("react").FC<{ lang: import("../i18n/dictionary").Lang, children: import("react").ReactNode }>} */
const AuthProvider = ({ lang, children }) => (
  <AppAuthProvider
    mode={AUTH_MODE}
    publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY}
    meUrl={`${API_BASE}/users/me`}
    clerkProps={{ localization: localization[lang] }}
    onDemoSignOut={clearDemoUser}
  >
    {children}
  </AppAuthProvider>
);

export default AuthProvider;
