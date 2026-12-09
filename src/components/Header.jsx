// File: src/components/Header.jsx

import { Link, NavLink } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import logo from "../assets/logo.png";
import ThemeToggle from "./ThemeToggle";
import { CART_EVENT, getCart } from "../utils/cartService";

const countItems = () =>
  getCart().reduce((acc, item) => acc + item.quantity, 0);

const Header = () => {
  const { t, i18n } = useTranslation();
  const [cartCount, setCartCount] = useState(countItems);
  const [bump, setBump] = useState(false);
  const prevCount = useRef(cartCount);

  useEffect(() => {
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

  const current = i18n.resolvedLanguage === "sv" ? "sv" : "en";
  const other = current === "sv" ? "en" : "sv";

  return (
    <header className="site-head">
      <Link to="/" className="site-brand" aria-label={t("header.title")}>
        <img src={logo} alt="" width="40" height="40" />
        <span>{t("header.title")}</span>
      </Link>

      <nav className="site-nav" aria-label={t("header.navAria")}>
        <NavLink to="/menu">{t("header.menu")}</NavLink>
      </nav>

      <div className="site-controls">
        <NavLink
          to="/cart"
          className="round cart-link"
          aria-label={t("header.viewCartAria")}
        >
          <svg viewBox="0 0 24 24" className={bump ? "bump" : undefined} aria-hidden="true">
            <path d="M3 3h2l.4 2M7 13h10l4-8H5.4" />
            <circle cx="9" cy="20" r="1" />
            <circle cx="18" cy="20" r="1" />
          </svg>
          {cartCount > 0 && <span className="cart-count">{cartCount}</span>}
        </NavLink>

        <NavLink
          to="/profile"
          className="round"
          aria-label={t("header.profileAria")}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20c0-4 4-7 8-7s8 3 8 7" />
          </svg>
        </NavLink>

        <ThemeToggle />

        <button
          type="button"
          className="round"
          lang={other}
          aria-label={t("header.languageAria")}
          title={t("header.languageAria")}
          onClick={() => i18n.changeLanguage(other)}
        >
          {other.toUpperCase()}
        </button>
      </div>
    </header>
  );
};

export default Header;
