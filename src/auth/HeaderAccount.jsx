// The right end of the header. Signed out it is a link to the login page, in the look of the kit's button; signed in it
// is Clerk's avatar menu (the demo build has its own account control).
import { useContext } from "react";
import { useAuth } from "@clerk/react";
import { AccountControl } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import { ClerkLoadedContext } from "./appAuth";
import DemoAccount from "./DemoAccount";
import { IS_DEMO } from "./mode";
import SignInLink from "./SignInLink";
import { hasSession } from "./session";
import { useSignInStalled } from "./useSignInStalled";

/** @typedef {{ lang: import("../i18n/dictionary").Lang }} Props */

// Until Clerk has answered, the cookie says which of the two to show.
const ClerkAccount = (/** @type {Props} */ { lang }) => {
  const { isLoaded, isSignedIn } = useAuth();
  const signedIn = isLoaded ? isSignedIn : hasSession(document.cookie);
  const signInLabel = dictionary[lang].header.signIn;
  // With no answer from Clerk the link stays: it leads to the page that says so.
  const stalled = useSignInStalled();
  if (!signedIn || stalled) return <AccountControl demo={<SignInLink to={routes[lang].login} label={signInLabel} />} />;
  return <AccountControl signInLabel={signInLabel} />;
};

const HeaderAccount = (/** @type {Props} */ { lang }) => {
  const clerkLoaded = useContext(ClerkLoadedContext);
  if (IS_DEMO) return <AccountControl demo={<DemoAccount lang={lang} />} />;
  if (clerkLoaded) return <ClerkAccount lang={lang} />;
  // The kit's `demo` slot is its way to show something of the app's own with none of Clerk's parts.
  return <AccountControl demo={<SignInLink to={routes[lang].login} label={dictionary[lang].header.signIn} />} />;
};

export default HeaderAccount;
