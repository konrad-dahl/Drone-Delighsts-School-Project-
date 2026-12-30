// What a page that needs the sign-in shows while it waits, and when it has waited too long.
import { dictionary } from "../i18n/dictionary";

/** @typedef {{ lang: import("../i18n/dictionary").Lang }} Props */

/** Sign-in cannot be reached: said in words, with a reload to try again. */
export const SignInUnavailable = (/** @type {Props} */ { lang }) => {
  const t = dictionary[lang];
  return (
    <div className="account-refused" role="alert">
      <p>{t.auth.unavailable}</p>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
        {t.checkout.tryAgain}
      </button>
    </div>
  );
};

/** A page that cannot be drawn before the sign-in has answered: its title, and "Loading…" or why it is not coming. */
export const SignInWaiting = (/** @type {Props & { title: string, stalled: boolean }} */ { lang, title, stalled }) => (
  <div className="page account">
    <h1 className="page-title">{title}</h1>
    {stalled ? (
      <SignInUnavailable lang={lang} />
    ) : (
      <p className="page-lede" role="status">
        {dictionary[lang].auth.loading}
      </p>
    )}
  </div>
);
