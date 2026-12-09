// File: src/pages/MenuPage.jsx

import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  addToCart,
  getCart,
  updateQuantity,
  removeFromCart,
} from "../utils/cartService";
import { getProducts } from "../api/productService";
import { foodSrc } from "../utils/images";

const categories = ["all", "starter", "main", "drink", "dessert", "favorites"];
const courses = ["starter", "main", "drink", "dessert"];

const Heart = ({ filled }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" data-filled={filled || undefined}>
    <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
  </svg>
);

const MenuPage = () => {
  const { t } = useTranslation();
  const [sortAsc, setSortAsc] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedItem, setSelectedItem] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [activeCategory, setActiveCategory] = useState("all");
  const opener = useRef(null);
  const closeButton = useRef(null);

  const [favorites, setFavorites] = useState(() => {
    try {
      const stored = localStorage.getItem("favorites");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  const [cartItems, setCartItems] = useState([]);

  const refreshCart = () => {
    setCartItems(getCart());
  };

  useEffect(() => {
    refreshCart();
  }, []);

  const [allItems, setAllItems] = useState([]);
  useEffect(() => {
    getProducts().then(setAllItems);
  }, []);

  useEffect(() => {
    localStorage.setItem("favorites", JSON.stringify(favorites));
  }, [favorites]);

  // The open sheet: Escape closes it, the page behind stays put, focus goes in and comes back.
  useEffect(() => {
    if (!selectedItem) return undefined;
    const trigger = opener.current;
    const onKey = (e) => {
      if (e.key === "Escape") setSelectedItem(null);
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      trigger?.focus?.();
    };
  }, [selectedItem]);

  const toggleFavorite = (id) => {
    setFavorites((prev) =>
      prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id]
    );
  };

  const handleItemClick = (item, event) => {
    opener.current = event.currentTarget;
    const cartEntry = cartItems.find((ci) => ci.id === item.id);
    setQuantity(cartEntry ? cartEntry.quantity : 1);
    setSelectedItem(item);
  };

  const handleCloseModal = () => {
    setSelectedItem(null);
  };

  const handleUpdateCart = (item, qty) => {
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

  const filteredItems = allItems
    .filter((item) => {
      if (activeCategory === "favorites") return favorites.includes(item.id);
      if (activeCategory === "all") return true;
      return item.category === activeCategory;
    })
    .filter((item) =>
      item.name.toLowerCase().includes(searchTerm.toLowerCase())
    )
    .sort((a, b) => (sortAsc ? a.price - b.price : b.price - a.price));

  const sections = courses
    .map((key) => ({
      key,
      items: filteredItems.filter((item) => item.category === key),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="page menu">
      <h1 className="page-title">{t("header.menu")}</h1>

      <div className="menu-tools">
        <div className="menu-search">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
          <input
            type="search"
            placeholder={t("menu.searchPlaceholder")}
            aria-label={t("menu.searchPlaceholder")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <button
          type="button"
          className="btn btn-quiet menu-sort"
          onClick={() => setSortAsc(!sortAsc)}
          aria-label={t("menu.sortToggle")}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className={sortAsc ? "is-asc" : undefined}
          >
            <path d="M12 5v14M6 13l6 6 6-6" />
          </svg>
          {sortAsc ? t("menu.sortLow") : t("menu.sortHigh")}
        </button>
      </div>

      <div className="menu-chips" role="group" aria-label={t("menu.categoriesAria")}>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            className="chip"
            aria-pressed={activeCategory === cat}
            onClick={() => setActiveCategory(cat)}
          >
            {t(`menu.categories.${cat}`)}
          </button>
        ))}
      </div>

      <p className="menu-count" aria-live="polite">
        {t("menu.count", { count: filteredItems.length })}
      </p>

      {sections.length === 0 && allItems.length > 0 && (
        <p className="menu-empty">{t("menu.noItems")}</p>
      )}

      {sections.map(({ key, items }) => (
        <section key={key} className="menu-section" aria-labelledby={`course-${key}`}>
          <h2 id={`course-${key}`}>{t(`menu.sectionLabels.${key}`)}</h2>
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
                    <span className="dish-name">{item.name}</span>
                    <span className="price">{t("price", { value: item.price })}</span>
                  </button>
                  <button
                    type="button"
                    className="dish-fav"
                    aria-pressed={liked}
                    aria-label={t("menu.toggleFavorite")}
                    title={t("menu.toggleFavorite")}
                    onClick={() => toggleFavorite(item.id)}
                  >
                    <Heart filled={liked} />
                  </button>
                  {cartEntry && cartEntry.quantity > 0 && (
                    <span className="dish-qty" title={t("menu.inCart")}>
                      <span className="visually-hidden">{t("menu.inCart")}</span>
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
        <div className="sheet-overlay" onClick={handleCloseModal}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-photo">
              <img src={foodSrc(selectedItem.image)} alt="" />
              <button
                type="button"
                className="round sheet-close"
                ref={closeButton}
                aria-label={t("menu.close")}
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
                aria-label={t("menu.toggleFavorite")}
                title={t("menu.toggleFavorite")}
                onClick={() => toggleFavorite(selectedItem.id)}
              >
                <Heart filled={favorites.includes(selectedItem.id)} />
              </button>
            </div>
            <div className="sheet-body">
              <h2 id="sheet-title">{selectedItem.name}</h2>
              <p className="muted">{selectedItem.description}</p>
              <div className="sheet-row">
                <span className="price sheet-price">
                  {t("price", { value: selectedItem.price })}
                </span>
                <div className="stepper">
                  <button
                    type="button"
                    aria-label={t("cart.decreaseQuantity")}
                    onClick={() => setQuantity(Math.max(0, quantity - 1))}
                  >
                    &minus;
                  </button>
                  <output aria-live="polite">{quantity}</output>
                  <button
                    type="button"
                    aria-label={t("cart.increaseQuantity")}
                    onClick={() => setQuantity(quantity + 1)}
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
                {quantity > 0
                  ? t("menu.setQuantity", { count: quantity })
                  : t("menu.removeFromCart")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MenuPage;
