// File: src/pages/CartPage.jsx

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import {
  getCart,
  updateQuantity,
  removeFromCart,
  clearCart,
  syncCart,
} from "../utils/cartService";
import { getProducts } from "../api/productService";
import { dishName } from "../utils/dishText";
import { foodSrc } from "../utils/images";
import { LIMITS } from "../../server/rules.js";

const CartPage = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const [cartItems, setCartItems] = useState(/** @type {ReturnType<typeof getCart>} */ ([]));

  // How many dishes were taken out of the cart because the menu no longer has them.
  const [removed, setRemoved] = useState(0);
  const [repriced, setRepriced] = useState(false);
  // Where the focus goes when the button that was pressed leaves with its line.
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));

  useEffect(() => {
    setCartItems(getCart());
    // Without an answer the cart stays as it was stored.
    getProducts().then(
      (menu) => {
        const { removed: gone, repriced: changed } = syncCart(menu);
        if (gone > 0) setRemoved(gone);
        if (changed > 0) setRepriced(true);
        setCartItems(getCart());
      },
      () => {},
    );
  }, []);

  const handleQuantityChange = (/** @type {number} */ id, /** @type {number} */ delta) => {
    const current = cartItems.find((item) => item.id === id);
    if (!current) return;
    const newQty = Math.max(1, current.quantity + delta);
    updateQuantity(id, newQty);
    setCartItems(getCart());
  };

  const handleRemove = (/** @type {number} */ id) => {
    removeFromCart(id);
    setCartItems(getCart());
    heading.current?.focus();
  };

  const handleClearCart = () => {
    clearCart();
    setCartItems([]);
    heading.current?.focus();
  };

  const total = cartItems.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  return (
    <div className="page cart">
      <h1 className="page-title" ref={heading} tabIndex={-1}>
        {t.cart.inCartTitle}
      </h1>

      {removed > 0 && (
        <p className="form-note cart-removed" role="status">
          {t.cart.offMenu(removed)}
        </p>
      )}

      {repriced && cartItems.length > 0 && (
        <p className="form-note cart-removed" role="status">
          {t.cart.repriced}
        </p>
      )}

      {cartItems.length === 0 ? (
        <div className="cart-empty">
          <div className="pad pad-small" aria-hidden="true">
            <div className="pad-disc" />
            <div className="pad-ring" />
            <div className="pad-ticks" />
          </div>
          <div>
            <p className="cart-empty-text">{t.cart.emptyMessage}</p>
            <Link to={r.menu} className="btn btn-primary btn-large">
              {t.cart.goToMenu}
            </Link>
          </div>
        </div>
      ) : (
        <div className="cart-layout">
          <div>
            <ul className="cart-list">
              {cartItems.map((item) => (
                <li key={item.id} className="cart-item">
                  <span className="cart-photo">
                    <img src={foodSrc(item.image)} alt="" />
                  </span>
                  <div className="cart-info">
                    <span className="cart-name">{dishName(item, lang)}</span>
                    <span className="muted cart-unit">
                      {t.price(item.price)}
                    </span>
                    <div className="stepper">
                      <button
                        type="button"
                        onClick={() => handleQuantityChange(item.id, -1)}
                        disabled={item.quantity <= 1}
                        aria-label={t.cart.decreaseQuantity(dishName(item, lang))}
                      >
                        &minus;
                      </button>
                      <output>{item.quantity}</output>
                      <button
                        type="button"
                        onClick={() => handleQuantityChange(item.id, 1)}
                        disabled={item.quantity >= LIMITS.maxQuantity}
                        aria-label={t.cart.increaseQuantity(dishName(item, lang))}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <span className="price cart-line">
                    {t.price(item.price * item.quantity)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemove(item.id)}
                    className="round cart-remove"
                    aria-label={t.cart.removeItem(dishName(item, lang))}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="btn-link cart-clear" onClick={handleClearCart}>
              {t.cart.clearCart}
            </button>
          </div>

          <aside className="summary" aria-label={t.cart.totalLabel}>
            <div className="summary-line">
              <span>{t.cart.totalLabel}</span>
              <strong className="summary-total">{t.price(total)}</strong>
            </div>
            <Link to={r.checkout} className="btn btn-primary btn-large btn-block">
              {t.cart.proceedToCheckout}
            </Link>
          </aside>
        </div>
      )}
    </div>
  );
};

export default CartPage;
