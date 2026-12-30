// File: src/pages/MenuPage.jsx

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import {
  addToCart,
  getCart,
  updateQuantity,
  removeFromCart,
} from "../utils/cartService";
import { getProducts } from "../api/productService";
import { foodSrc } from "../utils/images";
import { dishDescription, dishName } from "../utils/dishText";
import { searchDishes } from "../utils/menuSearch";
import { LIMITS } from "../../server/rules.js";

const categories = /** @type {const} */ (["all", "starter", "main", "drink", "dessert", "favorites"]);
const courses = /** @type {const} */ (["starter", "main", "drink", "dessert"]);

/** @typedef {import("../../server/seed.js").Product} Product */

const Heart = (/** @type {{ filled: boolean }} */ { filled }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" data-filled={filled || undefined}>
    <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
  </svg>
);

const MenuPage = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const [sortAsc, setSortAsc] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [activeCategory, setActiveCategory] = useState(/** @type {typeof categories[number]} */ ("all"));
  const opener = useRef(/** @type {HTMLElement | null} */ (null));
  const closeButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const sheet = useRef(/** @type {HTMLDialogElement | null} */ (null));

  const [favorites, setFavorites] = useState(/** @returns {number[]} */ () => {
    try {
      const stored = localStorage.getItem("favorites");
      const ids = stored ? JSON.parse(stored) : [];
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  });

  const [cartItems, setCartItems] = useState(/** @type {ReturnType<typeof getCart>} */ ([]));

  const refreshCart = () => {
    setCartItems(getCart());
  };

  useEffect(() => {
    refreshCart();
  }, []);

  const [allItems, setAllItems] = useState(/** @type {Product[]} */ ([]));
  const [loadFailed, setLoadFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    getProducts()
      .then((menu) => {
        setAllItems(menu);
        setLoaded(true);
      })
      .catch(() => setLoadFailed(true));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("favorites", JSON.stringify(favorites));
    } catch {
      // a browser that blocks storage shows the menu and forgets the favourites
    }
  }, [favorites]);

  // The open dish is part of the history entry, so the back button closes its sheet and a link from another page can
  // open it (`state.dish`). `state.opened` marks an entry this page added itself.
  const location = useLocation();
  const navigate = useNavigate();
  const selectedItem = allItems.find((item) => item.id === location.state?.dish) ?? null;
  const selectedId = selectedItem?.id;
  // Set while the sheet is on its way out, so that a second Escape does not go back a second step.
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [location.key]);

  // The sheet opens at the number already in the cart, or at one.
  useLayoutEffect(() => {
    if (selectedId !== undefined) setQuantity(getCart().find((item) => item.id === selectedId)?.quantity ?? 1);
  }, [selectedId]);

  // The open sheet is modal: the browser keeps the focus in it and Escape cancels it. The page behind stays put, and
  // the focus comes back to the dish it was opened from.
  useEffect(() => {
    if (!selectedItem) return undefined;
    const trigger = opener.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sheet.current?.showModal();
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      trigger?.focus?.();
    };
  }, [selectedItem]);

  const toggleFavorite = (/** @type {number} */ id) => {
    setFavorites((prev) =>
      prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id]
    );
  };

  const handleItemClick = (/** @type {Product} */ item, /** @type {import("react").MouseEvent<HTMLElement>} */ event) => {
    opener.current = event.currentTarget;
    navigate(".", { state: { dish: item.id, opened: true } });
  };

  const handleCloseModal = () => {
    if (closing.current) return;
    closing.current = true;
    // One step back where this page added the step. A visitor who came from a link to the dish stays on the menu.
    if (location.state?.opened) navigate(-1);
    else navigate(".", { replace: true, state: null });
  };

  const handleUpdateCart = (/** @type {Product} */ item, /** @type {number} */ qty) => {
    if (qty <= 0) {
      removeFromCart(item.id);
    } else {
      const cartEntry = cartItems.find((ci) => ci.id === item.id);
      if (cartEntry) {
        updateQuantity(item.id, qty);
      } else {
        addToCart(item, qty);
      }
    }
    refreshCart();
  };

  // A dish that is in the cart can be set to another number, or to none; one that is not is added.
  const selectedInCart = cartItems.some((ci) => ci.id === selectedItem?.id);

  const filteredItems = searchDishes(allItems, searchTerm, lang)
    .filter((item) => {
      if (activeCategory === "favorites") return favorites.includes(item.id);
      if (activeCategory === "all") return true;
      return item.category === activeCategory;
    })
    .sort((a, b) => (sortAsc ? a.price - b.price : b.price - a.price));

  const sections = courses
    .map((key) => ({
      key,
      items: filteredItems.filter((item) => item.category === key),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="page menu">
      <h1 className="page-title">{t.header.menu}</h1>

      <div className="menu-tools">
        <div className="menu-search">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
          <input
            type="search"
            placeholder={t.menu.searchPlaceholder}
            aria-label={t.menu.searchPlaceholder}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <button
          type="button"
          className="btn btn-quiet menu-sort"
          onClick={() => setSortAsc(!sortAsc)}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className={sortAsc ? "is-asc" : undefined}
          >
            <path d="M12 5v14M6 13l6 6 6-6" />
          </svg>
          {sortAsc ? t.menu.sortLow : t.menu.sortHigh}
        </button>
      </div>

      <div className="menu-chips" role="group" aria-label={t.menu.categoriesAria}>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            className="chip"
            aria-pressed={activeCategory === cat}
            onClick={() => setActiveCategory(cat)}
          >
            {t.menu.categories[cat]}
          </button>
        ))}
      </div>

      {loadFailed ? (
        <p className="menu-empty form-status is-error" role="alert">
          {t.menu.loadFailed}
        </p>
      ) : (
        <p className="menu-count" aria-live="polite">
          {loaded ? t.menu.count(filteredItems.length) : t.auth.loading}
        </p>
      )}

      {sections.length === 0 && allItems.length > 0 && (
        <p className="menu-empty">
          {activeCategory === "favorites" && favorites.length === 0 ? t.menu.noFavorites : t.menu.noItems}
        </p>
      )}

      {sections.map(({ key, items }) => (
        <section key={key} className="menu-section" aria-labelledby={`course-${key}`}>
          <h2 id={`course-${key}`}>{t.menu.sectionLabels[key]}</h2>
          <ul className="dishes">
            {items.map((item) => {
              const cartEntry = cartItems.find((ci) => ci.id === item.id);
              const liked = favorites.includes(item.id);
              return (
                <li className="dish" key={item.id}>
                  <button
                    type="button"
                    className="dish-open"
                    onClick={(e) => handleItemClick(item, e)}
                  >
                    <span className="dish-photo">
                      <img
                        src={foodSrc(item.image)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    </span>
                    <span className="dish-name">{dishName(item, lang)}</span>
                    <span className="price">{t.price(item.price)}</span>
                  </button>
                  <button
                    type="button"
                    className="dish-fav"
                    aria-pressed={liked}
                    aria-label={t.menu.toggleFavorite(dishName(item, lang))}
                    title={t.menu.toggleFavorite(dishName(item, lang))}
                    onClick={() => toggleFavorite(item.id)}
                  >
                    <Heart filled={liked} />
                  </button>
                  {cartEntry && cartEntry.quantity > 0 && (
                    <span className="dish-qty" title={t.menu.inCart}>
                      <span className="visually-hidden">{t.menu.inCart}</span>
                      {cartEntry.quantity}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {selectedItem && (
        <dialog
          ref={sheet}
          className="sheet"
          aria-labelledby="sheet-title"
          // A press on the dimmed page around the sheet lands on the dialog itself.
          onClick={(e) => e.target === e.currentTarget && handleCloseModal()}
          onCancel={(e) => {
            e.preventDefault();
            handleCloseModal();
          }}
          onClose={handleCloseModal}
        >
          <div className="sheet-photo">
            <img src={foodSrc(selectedItem.image)} alt="" />
            <button
              type="button"
              className="round sheet-close"
              ref={closeButton}
              aria-label={t.menu.close}
              onClick={handleCloseModal}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <button
              type="button"
              className="round sheet-fav"
              aria-pressed={favorites.includes(selectedItem.id)}
              aria-label={t.menu.toggleFavorite(dishName(selectedItem, lang))}
              title={t.menu.toggleFavorite(dishName(selectedItem, lang))}
              onClick={() => toggleFavorite(selectedItem.id)}
            >
              <Heart filled={favorites.includes(selectedItem.id)} />
            </button>
          </div>
          <div className="sheet-body">
            <h2 id="sheet-title">{dishName(selectedItem, lang)}</h2>
            <p className="muted">{dishDescription(selectedItem, lang)}</p>
            <div className="sheet-row">
              <span className="price sheet-price">
                {t.price(selectedItem.price)}
              </span>
              <div className="stepper">
                <button
                  type="button"
                  aria-label={t.cart.decreaseQuantity(dishName(selectedItem, lang))}
                  onClick={() => setQuantity(quantity - 1)}
                  disabled={quantity <= (selectedInCart ? 0 : 1)}
                >
                  &minus;
                </button>
                <output aria-live="polite">{quantity}</output>
                <button
                  type="button"
                  aria-label={t.cart.increaseQuantity(dishName(selectedItem, lang))}
                  onClick={() => setQuantity(quantity + 1)}
                  disabled={quantity >= LIMITS.maxQuantity}
                >
                  +
                </button>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-large btn-block"
              onClick={() => {
                handleUpdateCart(selectedItem, quantity);
                handleCloseModal();
              }}
            >
              {!selectedInCart
                ? t.menu.addToCart(quantity)
                : quantity > 0
                  ? t.menu.setQuantity(quantity)
                  : t.menu.removeFromCart}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
};

export default MenuPage;
