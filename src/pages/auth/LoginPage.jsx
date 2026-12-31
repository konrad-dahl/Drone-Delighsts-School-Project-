// File: src/pages/auth/LoginPage.jsx
// The address /login stays as a deep link. Clerk's own SignIn does the signing in (the demo build shows its demo
// people instead); the page the visitor came from is carried as a route key and the visitor returns to it afterwards.
// A sign-in that goes by way of Google comes back as a new page load with no such key. What the checkout has kept in the
// tab then says that the visitor was on the way to it.

import { useEffect, useState } from "react";
import { useAuth, useClerk } from "@clerk/react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { SignIn } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../../i18n/dictionary";
import { routes } from "../../site/routes";
import { IS_DEMO } from "../../auth/mode";
import { useAppAuth } from "../../auth/appAuth";
import DemoSignIn from "../../auth/DemoSignIn";
import { signInAnswer } from "../../auth/signInAnswer";
import { SignInUnavailable } from "../../auth/SignInUnavailable";
import { useSignInStalled } from "../../auth/useSignInStalled";
import { API_BASE } from "../../api/base";
import { getCart } from "../../utils/cartService";
import { readDraft } from "../../utils/checkoutDraft";

const LoginPage = (/** @type {{ lang: import("../../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const navigate = useNavigate();
  const { state } = useLocation();
  const { status } = useAppAuth();
  const stalled = useSignInStalled();
  const [leftCheckout] = useState(() => readDraft() !== null && getCart().length > 0);
  const fromCheckout = state?.from ? state.from === "checkout" : leftCheckout;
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
          {/* Said before an e-mail address is asked for. */}
          <p className="form-note demo-note">
            {t.auth.demoNote}
            <Link to={routes[lang].privacy} className="form-note-link">
              {t.footer.privacy}
            </Link>
          </p>
        </div>

        <div className="account-signin">
          {IS_DEMO ? (
            <DemoSignIn lang={lang} />
          ) : stalled ? (
            <SignInUnavailable lang={lang} />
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
// Right after a normal sign-in the app still reads "signed out" until the API answers, so the API is asked here and
// nothing is said until it has answered.
const ClerkSignIn = (/** @type {{ lang: import("../../i18n/dictionary").Lang, returnTo: string }} */ { lang, returnTo }) => {
  const t = dictionary[lang];
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const { authFetch, refresh } = useAppAuth();
  const [answer, setAnswer] = useState(/** @type {"refused" | "failed" | null} */ (null));
  useEffect(() => {
    if (!isSignedIn) return undefined;
    let current = true;
    signInAnswer(authFetch, `${API_BASE}/users/me`).then((said) => {
      if (!current) return;
      // Let in: have the app read it too, which takes the visitor on.
      if (said === "linked") refresh();
      else setAnswer(said);
    });
    return () => {
      current = false;
      setAnswer(null);
    };
  }, [isSignedIn, authFetch, refresh]);

  if (isLoaded && isSignedIn) {
    if (answer === "refused") {
      return (
        <div className="account-refused" role="alert">
          <p>{t.auth.refusedNotice}</p>
          <button type="button" className="btn btn-primary" onClick={() => signOut({ redirectUrl: routes[lang].login })}>
            {t.auth.refusedSignOut}
          </button>
        </div>
      );
    }
    if (answer === "failed") {
      return (
        <div className="account-refused" role="alert">
          <p>{t.auth.genericError}</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            {t.checkout.tryAgain}
          </button>
        </div>
      );
    }
    return (
      <p className="muted" role="status">
        {t.auth.loading}
      </p>
    );
  }
  return <SignIn routing="hash" withSignUp forceRedirectUrl={returnTo} signUpForceRedirectUrl={returnTo} />;
};

export default LoginPage;
