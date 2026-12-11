// File: src/pages/auth/LoginPage.jsx
// The address /login stays as a deep link. Clerk's own SignIn does the signing in (the demo build shows its demo
// people instead); the page the visitor came from is carried as a route key and the visitor returns to it afterwards.

import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { SignIn, useAppAuth } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../../i18n/dictionary";
import { routes } from "../../site/routes";
import { IS_DEMO } from "../../auth/mode";
import DemoSignIn from "../../auth/DemoSignIn";

const LoginPage = ({ lang }) => {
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
            <SignIn routing="hash" withSignUp forceRedirectUrl={returnTo} signUpForceRedirectUrl={returnTo} />
          )}
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
