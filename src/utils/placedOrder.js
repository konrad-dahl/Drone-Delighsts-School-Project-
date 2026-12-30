// The order the checkout has just placed, held in memory for the confirmation. That page shows it from here also when
// the sign-in cannot be read just then, so an order that was taken is never answered with a request to sign in. Nothing
// is kept once the confirmation is left.

/** @typedef {import("../../server/data.js").Order} Order */

let placed = /** @type {Order | null} */ (null);

export const keepPlacedOrder = (/** @type {Order} */ order) => {
  placed = order;
};

/** The order just placed, when it is the one asked about. */
export const placedOrder = (/** @type {string | null | undefined} */ uuid) => (placed && placed.uuid === uuid ? placed : null);

export const forgetPlacedOrder = () => {
  placed = null;
};
