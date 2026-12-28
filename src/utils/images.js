// Dish photos ship as WebP. Products in the API and in saved carts still name a .png file.
export const foodSrc = (/** @type {string} */ image) =>
  `/assets/food/${String(image).replace(/\.png$/i, ".webp")}`;
