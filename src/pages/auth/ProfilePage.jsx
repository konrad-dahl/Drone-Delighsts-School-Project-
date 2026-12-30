// File: src/pages/auth/ProfilePage.jsx
// The signed-in person's account: delivery details, order history, the download of their data and the two deletions.

import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { dictionary } from "../../i18n/dictionary";
import { routes } from "../../site/routes";
import { useRequireAuth } from "../../auth/useRequireAuth";
import { SignInWaiting } from "../../auth/SignInUnavailable";
import { useSignInStalled } from "../../auth/useSignInStalled";
import AccountData from "./AccountData";
import DeliveryForm from "./DeliveryForm";
import OrderHistory from "./OrderHistory";

const ProfilePage = (/** @type {{ lang: import("../../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const navigate = useNavigate();
  const [deleted, setDeleted] = useState(/** @type {import("./AccountData").Deleted | null} */ (null));
  // After a deletion the session ends on purpose, so the page stops sending the visitor to the login page.
  const { status, user, signOut } = useRequireAuth(lang, "profile", !deleted);

  const stalled = useSignInStalled();

  if (deleted) {
    const [title, said] = {
      data: [t.profile.dataDeletedTitle, t.profile.dataDeletedText],
      dataStillSignedIn: [t.profile.dataDeletedTitle, t.profile.dataDeletedStillSignedIn],
      signIn: [t.profile.deletedTitle, t.profile.deletedText],
    }[deleted];
    return (
      <div className="page account">
        <h1 className="page-title">{title}</h1>
        <p className="page-lede" role="status">
          {said}
        </p>
        <p className="account-user">
          <Link className="btn btn-primary btn-large" to={r.home}>
            {t.confirmation.goHome}
          </Link>
        </p>
      </div>
    );
  }

  if (status !== "signedIn" || !user) return <SignInWaiting lang={lang} title={t.profile.title} stalled={stalled} />;

  const handleLogout = async () => {
    navigate(r.home);
    await signOut();
  };

  return (
    <div className="page account">
      <h1 className="page-title">{t.profile.title}</h1>
      <p className="account-user">
        {t.profile.loggedInAs} <strong>{user.fullName || user.name || user.email}</strong>
        <button type="button" className="btn-link" onClick={handleLogout}>
          {t.profile.logout}
        </button>
      </p>

      {/* First: it is what "My orders" leads to. */}
      <OrderHistory lang={lang} />

      <div className="profile-grid">
        {/* Keyed by e-mail: a new person has no id until this form is saved. */}
        <DeliveryForm key={user.email} lang={lang} user={user} />
        <AccountData lang={lang} onDeleted={setDeleted} />
      </div>
    </div>
  );
};

export default ProfilePage;
