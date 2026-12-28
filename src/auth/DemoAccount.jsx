// The demo build's part of the header's account control (the kit's `demo` prop): the same button when signed out, and
// a round avatar with the person's initial that leads to the profile when signed in.
import { Link } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import { useAppAuth } from "./appAuth";
import SignInLink from "./SignInLink";

const DemoAccount = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  /** @type {import("@konrad-dahl/clerk-kit/react").AppAuth<import("../../server/data.js").PublicUser>} */
  const { status, user } = useAppAuth();

  if (status === "loading") return null;
  if (status === "signedOut") return <SignInLink to={r.login} label={t.header.signIn} />;
  const label = user?.name || user?.email || "?";
  return (
    <Link to={r.profile} className="account-trigger" aria-label={t.header.accountAria(label)} title={label}>
      <span className="account-avatar demo-avatar">{label.charAt(0).toUpperCase()}</span>
    </Link>
  );
};

export default DemoAccount;
