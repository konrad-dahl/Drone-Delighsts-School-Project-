// File: src/api/productService.js

import { API_BASE } from "./base";

/**
 * The menu. It may come from the browser's cache for a minute; `{ cache: "no-cache" }` asks the API.
 *
 * @param {RequestInit} [init]
 * @returns {Promise<import("../../server/seed.js").Product[]>}
 */
export const getProducts = async (init) => {
  const res = await fetch(`${API_BASE}/products`, init);
  if (!res.ok) {
    throw new Error(`Failed to fetch products: ${res.status} ${res.statusText}`);
  }
  return await res.json();
};
