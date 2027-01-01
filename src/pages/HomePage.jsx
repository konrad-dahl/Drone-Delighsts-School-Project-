// File: src/pages/HomePage.jsx

import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import { getProducts } from "../api/productService";
import { foodSrc } from "../utils/images";
import { dishDescription, dishName } from "../utils/dishText";

const STEPS = /** @type {const} */ (["order", "takeoff", "landing"]);

const HomePage = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const [products, setProducts] = useState(/** @type {import("../../server/seed.js").Product[]} */ ([]));
  const strip = useRef(/** @type {HTMLUListElement | null} */ (null));

  useEffect(() => {
    // Without the menu the page stands as it is, with no dishes to show.
    getProducts().then(setProducts, () => {});
  }, []);

  const trending = products.slice(0, 5);

  const scrollStrip = (/** @type {1 | -1} */ direction) => {
    const el = strip.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <div className="home">
      <section className="hero page">
        <div className="hero-copy">
          <h1 className="hero-name">{t.header.title}</h1>
          <p className="hero-lines">
            <span>{t.home.heroLine1}</span>
            <span className="hero-accent">{t.home.heroLine2}</span>
          </p>
          <p className="hero-lede">{t.home.heroLede}</p>
          <div className="hero-ctas">
            <Link className="btn btn-primary btn-large" to={r.menu}>
              {t.home.viewMenu}
            </Link>
            <a className="btn btn-quiet btn-large" href="#how">
              {t.home.howLink}
            </a>
          </div>
        </div>

        <div className="hero-pad">
          <div className="pad" data-land>
            <div className="pad-disc" />
            <div className="pad-ring" />
            <div className="pad-ticks" />
            <div className="pad-shadow" />
            <div className="pad-plate">
              <img
                src={foodSrc("hero-pizza.png")}
                alt={t.home.heroImageAlt}
                width="900"
                height="900"
                fetchPriority="high"
              />
            </div>
          </div>
        </div>

        <dl className="hero-rail">
          {products.length > 0 && (
            <div>
              <dt>{t.home.railDishes}</dt>
              <dd>{products.length}</dd>
            </div>
          )}
          <div>
            <dt>{t.home.railPay}</dt>
            <dd>{t.home.railPayValue}</dd>
          </div>
          <div>
            <dt>{t.home.railLanguages}</dt>
            <dd>{t.home.railLanguagesValue}</dd>
          </div>
        </dl>
      </section>

      {products.length > 0 && (
        <section className="sec page" aria-labelledby="trending-title">
          <div className="trending-head">
            <h2 className="sec-title" id="trending-title">
              {t.home.trendingTitle}
            </h2>
            <div className="trending-nav">
              <button
                type="button"
                className="round"
                aria-label={t.home.previous}
                onClick={() => scrollStrip(-1)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M15 5l-7 7 7 7" />
                </svg>
              </button>
              <button
                type="button"
                className="round"
                aria-label={t.home.next}
                onClick={() => scrollStrip(1)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          </div>

          <ul className="strip" ref={strip}>
            {trending.map((item) => (
              <li key={item.id}>
                <Link className="strip-card" to={r.menu} state={{ dish: item.id }}>
                  <span className="strip-photo">
                    <img
                      src={foodSrc(item.image)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  </span>
                  <span className="strip-name">{dishName(item, lang)}</span>
                  <span className="strip-desc">{dishDescription(item, lang)}</span>
                  <span className="price">{t.price(item.price)}</span>
                </Link>
              </li>
            ))}
          </ul>

          <Link className="btn btn-quiet strip-all" to={r.menu}>
            {t.home.exploreFullMenu}
          </Link>
        </section>
      )}

      <section className="sec page" id="how" aria-labelledby="how-title">
        <div className="sec-head">
          <h2 className="sec-title" id="how-title">
            {t.home.howTitle}
          </h2>
        </div>
        <ol className="steps">
          {STEPS.map((key) => (
            <li key={key}>
              <h3>{t.home.steps[key].title}</h3>
              <p>{t.home.steps[key].text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="page cta-wrap" aria-labelledby="cta-title">
        <div className="cta">
          <div>
            <h2 className="sec-title" id="cta-title">
              {t.home.ctaTitle}
            </h2>
            <p className="sec-lede">{t.home.ctaText}</p>
          </div>
          <Link className="btn btn-primary btn-large" to={r.menu}>
            {t.home.startOrder}
          </Link>
        </div>
      </section>
    </div>
  );
};

export default HomePage;
