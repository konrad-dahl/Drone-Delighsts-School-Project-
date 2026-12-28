// File: src/api/orderService.js
// Orders belong to the signed-in person. Every call takes `authFetch` from useAppAuth(), which sends the session.

import { ANSWER_TIMEOUT_MS, API_BASE, apiError, JSON_HEADERS } from "./base";

/** @typedef {import("./base").AuthFetch} AuthFetch */
/** @typedef {import("../../server/data.js").Order} Order */

/** Whether the API answers right now. */
export const apiAnswers = async () => {
  try {
    const res = await fetch(`${API_BASE}/health`, { cache: "no-store", signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) });
    return res.ok && (await res.json()).status === "ok";
  } catch {
    return false;
  }
};

/**
 * Places an order. The body names dishes and quantities only; the server prices them and answers with the order.
 * Sent again with the same key, it answers with the order already placed and writes nothing.
 *
 * @param {AuthFetch} authFetch
 * @param {ReturnType<import("../utils/profile").orderPayload>} order
 * @param {string} key  from orderKey() in utils/cartService.js
 * @returns {Promise<Order>}
 */
export const placeOrder = async (authFetch, order, key) => {
  const res = await authFetch(`${API_BASE}/orders`, {
    method: "POST",
    headers: { ...JSON_HEADERS, "Idempotency-Key": key },
    body: JSON.stringify(order),
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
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
