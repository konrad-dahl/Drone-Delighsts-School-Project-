// File: src/utils/cartService.js

import { LIMITS } from "../../server/rules.js";

const STORAGE_KEY = "drone-cart";
const ORDER_KEY = "drone-order-key";

/** @typedef {import("../../server/seed.js").Product & { quantity: number }} CartItem */

/** No more of one dish than an order takes. */
const capped = (/** @type {number} */ quantity) => Math.min(quantity, LIMITS.maxQuantity);

/** True for a stored entry with everything the pages and the order read from a dish in the cart. */
const isItem = (/** @type {any} */ item) =>
  Number.isInteger(item?.id) &&
  typeof item.name === "string" &&
  Number.isFinite(item.price) &&
  typeof item.image === "string" &&
  Number.isInteger(item.quantity) &&
  item.quantity > 0;

/**
 * The stored cart. What is not a list reads as empty, and an entry that is not a whole dish is left out.
 *
 * @returns {CartItem[]}
 */
export const getCart = () => {
  try {
    const cart = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(cart)) return [];
    return cart.filter(isItem).map((item) => ({ ...item, quantity: capped(item.quantity) }));
  } catch (error) {
    console.error("Failed to parse cart from localStorage:", error);
    return [];
  }
};

export const CART_EVENT = "cart:change";

const announce = () => window.dispatchEvent(new Event(CART_EVENT));

/** Writes to the browser's storage, where it has one: it can refuse, as with all cookies blocked, or be full. */
const store = (/** @type {() => void} */ write) => {
  try {
    write();
  } catch {
    // the page goes on without what could not be kept
  }
};

export const saveCart = (/** @type {CartItem[]} */ cart) => {
  store(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)));
  announce();
};

export const addToCart = (/** @type {import("../../server/seed.js").Product} */ item, quantity = 1) => {
  const cart = getCart();
  const existing = cart.find((i) => i.id === item.id);
  if (existing) {
    existing.quantity = capped(existing.quantity + quantity);
  } else {
    cart.push({ ...item, quantity: capped(quantity) });
  }
  saveCart(cart);
};

export const updateQuantity = (/** @type {number} */ id, /** @type {number} */ newQty) => {
  const cart = getCart().flatMap((item) => {
    if (item.id !== id) return [item];
    return newQty > 0 ? [{ ...item, quantity: capped(newQty) }] : [];
  });
  saveCart(cart);
};

export const removeFromCart = (/** @type {number} */ id) => {
  const cart = getCart().filter((item) => item.id !== id);
  saveCart(cart);
};

/** Gives every dish in the cart its price on the menu as it is now; a dish the menu does not name keeps its own. */
export const repriceCart = (/** @type {import("../../server/seed.js").Product[]} */ menu) => {
  const prices = new Map(menu.map((product) => [product.id, product.price]));
  saveCart(getCart().map((item) => ({ ...item, price: prices.get(item.id) ?? item.price })));
};

/**
 * Brings the stored cart to the menu: each dish takes the menu's names, descriptions, picture and price, and one the
 * menu no longer has is taken out. Quantities stay. Says how many dishes were taken out and how many changed price.
 */
export const syncCart = (/** @type {import("../../server/seed.js").Product[]} */ menu) => {
  const cart = getCart();
  const dishes = new Map(menu.map((product) => [product.id, product]));
  const next = cart.flatMap((item) => {
    const dish = dishes.get(item.id);
    return dish ? [{ ...dish, quantity: item.quantity }] : [];
  });
  const repriced = cart.filter((item) => dishes.has(item.id) && dishes.get(item.id)?.price !== item.price).length;
  if (JSON.stringify(next) !== JSON.stringify(cart)) saveCart(next);
  return { removed: cart.length - next.length, repriced };
};

export const clearCart = () => {
  store(() => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(ORDER_KEY);
  });
  announce();
};

/** A short mark of a text (32-bit FNV-1a): enough to tell two orders apart without keeping their details. */
const markOf = (/** @type {string} */ text) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16);
};

/**
 * The key an order is sent with. The same basket to the same address gets the same key until the cart is cleared, also
 * after a reload or from another tab, whatever the note or the payment details say by then: an order whose answer was
 * lost is not placed a second time. A changed basket or address gets a new key. So does a changed note on an order that
 * was answered and still waits to be paid on Stripe's page.
 *
 * @param {{ items: unknown, delivery: unknown, deliveryNote?: string }} order  the request body
 * @returns {string}
 */
export const orderKey = ({ items, delivery, deliveryNote = "" }) => {
  // Trimmed as the server stores it: details filled in again from the saved profile are still the same order.
  const mark = markOf(JSON.stringify({ items, delivery }, (_, value) => (typeof value === "string" ? value.trim() : value)));
  const note = markOf(deliveryNote.trim());
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null");
    if (saved?.mark === mark && (!saved.uuid || saved.note === note)) return saved.key;
  } catch {
    // an unreadable entry is written over
  }
  // getRandomValues, unlike randomUUID, also works on a page served over plain http.
  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  store(() => localStorage.setItem(ORDER_KEY, JSON.stringify({ mark, key, note })));
  return key;
};

/** The order now being paid on Stripe's page, and what the cart held when it left for it. */
export const rememberOrder = (/** @type {string} */ uuid) => {
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null");
    if (saved) localStorage.setItem(ORDER_KEY, JSON.stringify({ ...saved, uuid, cart: cartMark() }));
  } catch {
    // an unreadable entry: the cart is then kept
  }
};

/**
 * For an order that was sent and came back with nothing to pay: it was sent before, and this press did not leave to pay
 * for it, so its confirmation is no reason to empty the cart. The key stays, for the server to answer.
 */
export const forgetPayment = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null");
    if (saved) localStorage.setItem(ORDER_KEY, JSON.stringify({ mark: saved.mark, key: saved.key }));
  } catch {
    // an unreadable entry names no order
  }
};

/**
 * Empties the cart once the order it went into is paid. A cart that has changed since, or that belongs to another
 * order, stays.
 */
export const clearPaidCart = (/** @type {string} */ uuid) => {
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null");
    if (saved?.uuid === uuid && saved.cart === cartMark()) clearCart();
  } catch {
    // as above
  }
};

const cartMark = () => markOf(JSON.stringify(getCart().map((item) => [item.id, item.quantity])));
