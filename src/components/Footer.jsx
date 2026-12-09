// File: src/components/Footer.jsx

import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

const Footer = () => {
  const { t } = useTranslation();

  return (
    <footer className="site-foot">
      <div className="site-foot-main">
        <div>
          <p className="site-foot-title">{t("header.title")}</p>
          <p className="site-foot-line">{t("footer.line")}</p>
        </div>
        <nav className="site-foot-nav" aria-label={t("footer.navAria")}>
          <Link to="/menu">{t("header.menu")}</Link>
          <Link to="/cart">{t("footer.cart")}</Link>
          <Link to="/profile">{t("footer.account")}</Link>
        </nav>
      </div>
      <p className="site-foot-base">
        <span>{t("footer.copyright", { year: new Date().getFullYear() })}</span>
        <span>
          {t("footer.builtBy")}{" "}
          <a href="https://konradsystems.se" className="site-foot-author">Konrad Dahl</a>
        </span>
      </p>
    </footer>
  );
};

export default Footer;
