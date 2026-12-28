// File: src/api/orderService.js
// Orders belong to the signed-in person. Every call takes `authFetch` from useAppAuth(), which sends the session.

import { API_BASE, apiError, JSON_HEADERS } from "./base";

/** @typedef {import("./base").AuthFetch} AuthFetch */
/** @typedef {import("../../server/data.js").Order} Order */

/**
 * Places an order. The body names dishes and quantities only; the server prices them and answers with the order.
 *
 * @param {AuthFetch} authFetch
 * @param {ReturnType<import("../utils/profile").orderPayload>} order
 * @returns {Promise<Order>}
 */
export const placeOrder = async (authFetch, order) => {
  const res = await authFetch(`${API_BASE}/orders`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(order),
  });
  if (!res.ok) throw await apiError(res, "Placing the order");
  return await res.json();
};

/**
 * @param {AuthFetch} authFetch
 * @returns {Promise<Order[]>}
 */
export const getOrders = async (authFetch) => {
  const res = await authFetch(`${API_BASE}/orders`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw await apiError(res, "Loading the orders");
  return await res.json();
};

/**
 * One of the person's own orders by its uuid; null when there is none.
 *
 * @param {AuthFetch} authFetch
 * @param {string} uuid
 * @returns {Promise<Order | null>}
 */
export const getOrder = async (authFetch, uuid) => {
  const res = await authFetch(`${API_BASE}/orders/${encodeURIComponent(uuid)}`, {
    headers: { Accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw await apiError(res, "Loading the order");
  return await res.json();
};
