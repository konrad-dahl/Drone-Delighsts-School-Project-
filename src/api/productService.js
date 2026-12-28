// File: src/api/productService.js

import { API_BASE } from "./base";

/** @returns {Promise<import("../../server/seed.js").Product[]>} */
export const getProducts = async () => {
  const res = await fetch(`${API_BASE}/products`);
  if (!res.ok) {
    throw new Error(`Failed to fetch products: ${res.status} ${res.statusText}`);
  }
  return await res.json();
};
