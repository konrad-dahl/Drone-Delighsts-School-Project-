// File: src/components/Footer.jsx

import { Link } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";

const Footer = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];

  return (
    <footer className="site-foot">
      <div className="site-foot-main">
        <div>
          <p className="site-foot-title">{t.header.title}</p>
          <p className="site-foot-line">{t.footer.line}</p>
        </div>
        <nav className="site-foot-nav" aria-label={t.footer.navAria}>
          <Link to={r.menu}>{t.header.menu}</Link>
          <Link to={r.cart}>{t.footer.cart}</Link>
          <Link to={r.profile}>{t.footer.account}</Link>
          <Link to={r.privacy}>{t.footer.privacy}</Link>
        </nav>
      </div>
      <p className="site-foot-base">
        <span>{t.footer.copyright(new Date().getFullYear())}</span>
        <span>
          {t.footer.builtBy}{" "}
          <a href="https://konradsystems.se" className="site-foot-author">Konrad Dahl</a>
        </span>
      </p>
    </footer>
  );
};

export default Footer;
