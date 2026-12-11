// The demo build's part of the header's account control (the kit's `demo` prop): the same button when signed out, and
// a round avatar with the person's initial that leads to the profile when signed in.
import { Link } from "react-router-dom";
import { useAppAuth } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";

const DemoAccount = ({ lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const { status, user } = useAppAuth();

  if (status === "loading") return null;
  if (status === "signedOut") {
    return (
      <Link to={r.login} className="account-button">
        {t.header.signIn}
      </Link>
    );
  }
  const label = user?.name || user?.email || "?";
  return (
    <Link to={r.profile} className="account-trigger" aria-label={t.header.accountAria(label)} title={label}>
      <span className="account-avatar demo-avatar">{label.charAt(0).toUpperCase()}</span>
    </Link>
  );
};

export default DemoAccount;
