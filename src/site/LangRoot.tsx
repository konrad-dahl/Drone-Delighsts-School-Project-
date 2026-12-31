// The root route component. The language comes from the address. On every route change it sets <html lang> and the
// title, writes the canonical and hreflang links of the current page into <head> and starts the new page at its top. It also renders the
// page frame: skip link, header with the language switch, the page, footer. The sign-in provider sits here too, so
// Clerk's own widgets take the language of the address.
import { useEffect, useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import AuthProvider from "../auth/AuthProvider";
import ErrorBoundary from "../components/ErrorBoundary";
import Footer from "../components/Footer";
import Header from "../components/Header";
import { dictionary } from "../i18n/dictionary";
import { cleanPath, headLinks } from "./headLinks";
import { pageTitle } from "./pageTitle";
import { langOf, routes } from "./routes";

export default function LangRoot() {
  const path = cleanPath(useLocation().pathname);
  const lang = langOf(path);
  const t = dictionary[lang];

  // A layout effect runs before the browser paints, so the first frame of /en already carries lang="en".
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    document.title = pageTitle(path);
    document.head.querySelectorAll("link[data-lang-link]").forEach((el) => el.remove());
    for (const l of headLinks(path)) {
      const el = document.createElement("link");
      el.rel = l.rel;
      el.href = l.href;
      if (l.hreflang) el.hreflang = l.hreflang;
      el.dataset.langLink = "";
      document.head.appendChild(el);
    }
  }, [lang, path]);

  // A new page starts at its top, like a new document would: at once, where the stylesheet would have it glide there.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [path]);

  return (
    <AuthProvider lang={lang} signInPage={path === routes[lang].login}>
      <div className="app">
        <a className="skip-link" href="#main">
          {t.header.skip}
        </a>
        <Header lang={lang} />
        <main id="main" className="app-main">
          <ErrorBoundary lang={lang} path={path}>
            <Outlet />
          </ErrorBoundary>
        </main>
        <Footer lang={lang} />
      </div>
    </AuthProvider>
  );
}
