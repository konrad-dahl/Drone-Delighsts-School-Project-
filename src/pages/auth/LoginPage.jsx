// File: src/pages/auth/LoginPage.jsx
// The address /login stays as a deep link. Clerk's own SignIn does the signing in (the demo build shows its demo
// people instead); the page the visitor came from is carried as a route key and the visitor returns to it afterwards.

import { useEffect, useState } from "react";
import { useAuth, useClerk } from "@clerk/react";
import { useLocation, useNavigate } from "react-router-dom";
import { SignIn } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../../i18n/dictionary";
import { routes } from "../../site/routes";
import { IS_DEMO } from "../../auth/mode";
import { useAppAuth } from "../../auth/appAuth";
import DemoSignIn from "../../auth/DemoSignIn";

const LoginPage = (/** @type {{ lang: import("../../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const navigate = useNavigate();
  const { state } = useLocation();
  const { status } = useAppAuth();
  const fromCheckout = state?.from === "checkout";
  const returnTo = fromCheckout ? routes[lang].checkout : routes[lang].profile;

  // Already signed in, or just signed in: go back to where the visitor was headed.
  useEffect(() => {
    if (status === "signedIn") navigate(returnTo, { replace: true });
  }, [status, navigate, returnTo]);

  return (
    <div className="page account">
      <div className="account-layout">
        <div className="account-intro">
          <h1 className="page-title">{t.auth.loginTitle}</h1>
          <p className="page-lede">{fromCheckout ? t.auth.loginLedeCheckout : t.auth.loginLede}</p>
        </div>

        <div className="account-signin">
          {IS_DEMO ? (
            <DemoSignIn lang={lang} />
          ) : (
            <ClerkSignIn lang={lang} returnTo={returnTo} />
          )}
        </div>
      </div>
    </div>
  );
};

// Clerk has a session but the API refused to link it to an account (the app reads that as signed out). Clerk's SignIn
// would send the person straight back to the page that sent them here, in a loop; say so and offer a sign-out instead.
// Right after a normal sign-in the app still reads "signed out" until the API answers, so it waits before saying so.
const ClerkSignIn = (/** @type {{ lang: import("../../i18n/dictionary").Lang, returnTo: string }} */ { lang, returnTo }) => {
  const t = dictionary[lang];
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!isSignedIn) return undefined;
    const timer = setTimeout(() => setWaited(true), 2500);
    return () => clearTimeout(timer);
  }, [isSignedIn]);

  if (isLoaded && isSignedIn && waited) {
    return (
      <div className="account-refused" role="alert">
        <p>{t.auth.refusedNotice}</p>
        <button type="button" className="btn btn-primary" onClick={() => signOut({ redirectUrl: routes[lang].login })}>
          {t.auth.refusedSignOut}
        </button>
      </div>
    );
  }
  if (isLoaded && isSignedIn) return null;
  return <SignIn routing="hash" withSignUp forceRedirectUrl={returnTo} signUpForceRedirectUrl={returnTo} />;
};

export default LoginPage;
