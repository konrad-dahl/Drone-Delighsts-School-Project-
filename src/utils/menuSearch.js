// The menu's search: a dish matches when every word typed is somewhere in its name or description, in the page's
// language. Spaces around and between the words count for nothing.
import { dishDescription, dishName } from "./dishText";

/** @typedef {import("../../server/seed.js").Product} Product */

/**
 * @param {Product[]} dishes
 * @param {string} term  what is in the search field
 * @param {import("../i18n/dictionary").Lang} lang
 */
export const searchDishes = (dishes, term, lang) => {
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  return dishes.filter((dish) => {
    const text = `${dishName(dish, lang)} ${dishDescription(dish, lang)}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
};
