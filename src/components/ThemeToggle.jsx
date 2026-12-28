// File: src/components/ThemeToggle.jsx

import { useState } from "react";
import { dictionary } from "../i18n/dictionary";

const readTheme = () =>
  document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light";

// index.html applies the saved theme before first paint; this reflects and changes it.
const ThemeToggle = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const [theme, setTheme] = useState(readTheme);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Private mode: the theme still changes for this visit.
    }
    setTheme(next);
  };

  return (
    <button
      type="button"
      className="round"
      aria-pressed={theme === "dark"}
      aria-label={t.header.themeAria}
      title={t.header.themeAria}
      onClick={toggle}
    >
      {theme === "dark" ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20.5 14.6A8.6 8.6 0 1 1 9.4 3.5a6.9 6.9 0 0 0 11.1 11.1Z" />
        </svg>
      )}
    </button>
  );
};

export default ThemeToggle;
