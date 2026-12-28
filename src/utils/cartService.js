// File: src/utils/cartService.js

import { LIMITS } from "../../server/rules.js";

const STORAGE_KEY = "drone-cart";

/** @typedef {import("../../server/seed.js").Product & { quantity: number }} CartItem */

/** No more of one dish than an order takes. */
const capped = (/** @type {number} */ quantity) => Math.min(quantity, LIMITS.maxQuantity);

/** @returns {CartItem[]} */
export const getCart = () => {
  try {
    const cart = localStorage.getItem(STORAGE_KEY);
    return cart ? JSON.parse(cart) : [];
  } catch (error) {
    console.error("Failed to parse cart from localStorage:", error);
    return [];
  }
};

export const CART_EVENT = "cart:change";

const announce = () => window.dispatchEvent(new Event(CART_EVENT));

export const saveCart = (/** @type {CartItem[]} */ cart) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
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

export const clearCart = () => {
  localStorage.removeItem(STORAGE_KEY);
  announce();
};
