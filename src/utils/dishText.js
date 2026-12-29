// A dish's name and description in the language of the page. The menu carries both; a cart stored before it did has only
// the English ones, until the cart is brought to the menu (syncCart).

/** @typedef {import("../i18n/dictionary").Lang} Lang */
/** @typedef {import("../../server/seed.js").Product} Product */

export const dishName = (/** @type {Product} */ dish, /** @type {Lang} */ lang) => (lang === "sv" && dish.nameSv) || dish.name;

export const dishDescription = (/** @type {Product} */ dish, /** @type {Lang} */ lang) =>
  (lang === "sv" && dish.descriptionSv) || dish.description;
