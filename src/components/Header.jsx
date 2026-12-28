// File: src/components/Header.jsx

import { Link, NavLink, useLocation } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { AccountControl } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../i18n/dictionary";
import { cleanPath } from "../site/headLinks";
import { otherLang, routes } from "../site/routes";
import Logo from "./Logo";
import { IS_DEMO } from "../auth/mode";
import DemoAccount from "../auth/DemoAccount";
import ThemeToggle from "./ThemeToggle";
import { CART_EVENT, getCart } from "../utils/cartService";

const countItems = () =>
  getCart().reduce((acc, item) => acc + item.quantity, 0);

const Header = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const { pathname, state } = useLocation();
  const [cartCount, setCartCount] = useState(countItems);
  const [bump, setBump] = useState(false);
  const prevCount = useRef(cartCount);

  useEffect(() => {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const update = () => {
      const next = countItems();
      if (next > prevCount.current) {
        setBump(true);
        clearTimeout(timer);
        timer = setTimeout(() => setBump(false), 400);
      }
      prevCount.current = next;
      setCartCount(next);
    };
    window.addEventListener(CART_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(CART_EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);

  const other = lang === "sv" ? "en" : "sv";

  return (
    <header className="site-head">
      <Link to={r.home} className="site-brand" aria-label={t.header.title}>
        <Logo size={40} />
        <span>{t.header.title}</span>
      </Link>

      <nav className="site-nav" aria-label={t.header.navAria}>
        <NavLink to={r.menu}>{t.header.menu}</NavLink>
      </nav>

      <div className="site-controls">
        <NavLink
          to={r.cart}
          className="round cart-link"
          aria-label={t.header.viewCartAria}
        >
          <svg viewBox="0 0 24 24" className={bump ? "bump" : undefined} aria-hidden="true">
            <path d="M3 3h2l.4 2M7 13h10l4-8H5.4" />
            <circle cx="9" cy="20" r="1" />
            <circle cx="18" cy="20" r="1" />
          </svg>
          {cartCount > 0 && <span className="cart-count">{cartCount}</span>}
        </NavLink>

        <NavLink
          to={r.profile}
          className="round"
          aria-label={t.header.profileAria}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20c0-4 4-7 8-7s8 3 8 7" />
          </svg>
        </NavLink>

        <ThemeToggle lang={lang} />

        {/* The same page in the other language. The router state travels along, so a confirmation keeps its order. */}
        <Link
          className="round"
          to={otherLang(lang, cleanPath(pathname))}
          state={state}
          lang={other}
          hrefLang={other}
          aria-label={t.header.languageAria}
          title={t.header.languageAria}
        >
          {other.toUpperCase()}
        </Link>

        {/* The shared account control sits at the right end of the header (clerk-kit, contract section 11). */}
        <AccountControl signInLabel={t.header.signIn} demo={IS_DEMO ? <DemoAccount lang={lang} /> : undefined} />
      </div>
    </header>
  );
};

export default Header;
