// File: src/api/orderService.js
// Orders belong to the signed-in person. Every call takes `authFetch` from useAppAuth(), which sends the session.

import { ANSWER_TIMEOUT_MS, API_BASE, apiError, JSON_HEADERS } from "./base";

/** @typedef {import("./base").AuthFetch} AuthFetch */
/** @typedef {import("../../server/data.js").Order} Order */

/**
 * Whether the API answers right now, and whether payment happens on Stripe's page: null when it does not answer.
 *
 * @returns {Promise<{ stripe: boolean } | null>}
 */
export const apiAnswers = async () => {
  try {
    const res = await fetch(`${API_BASE}/health`, { cache: "no-store", signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) });
    if (!res.ok) return null;
    const health = await res.json();
    return health.status === "ok" ? { stripe: health.payments === "stripe" } : null;
  } catch {
    return null;
  }
};

/**
 * Places an order. The body names dishes and quantities only; the server prices them and answers with the order.
 * Sent again with the same key, it answers with the order already placed and writes nothing.
 *
 * With payment on Stripe's page the answer also holds `checkoutUrl`, the page to pay on, or null when there is nothing
 * to pay.
 *
 * @param {AuthFetch} authFetch
 * @param {ReturnType<import("../utils/profile").orderPayload> & { expectedTotal?: number, lang?: "sv" | "en" }} order
 * @param {string} key  from orderKey() in utils/cartService.js
 * @returns {Promise<Order & { checkoutUrl?: string | null }>}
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
  const res = await authFetch(`${API_BASE}/orders`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
  });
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
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw await apiError(res, "Loading the order");
  return await res.json();
};

/** Cancelling, and paying for a placed order, ask Stripe more than once, so they have longer to answer than a checkout. */
const STRIPE_TIMEOUT_MS = 30_000;

/**
 * Asks for the payment page of an order that is already placed; no order is made. Resolves to the order as it is now,
 * with `checkoutUrl`, which is null when there is nothing to pay just then.
 *
 * @param {AuthFetch} authFetch
 * @param {string} uuid
 * @param {"sv" | "en"} lang  the language of the payment page
 * @returns {Promise<Order & { checkoutUrl: string | null }>}
 */
export const payOrder = async (authFetch, uuid, lang) => {
  const res = await authFetch(`${API_BASE}/orders/${encodeURIComponent(uuid)}/pay`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ lang }),
    signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
  });
  if (!res.ok) throw await apiError(res, "Opening the payment page");
  return await res.json();
};

/**
 * Cancels an order paid through Stripe, or one still waiting to be; a paid one is refunded. Resolves to the order.
 *
 * @param {AuthFetch} authFetch
 * @param {string} uuid
 * @returns {Promise<Order>}
 */
export const cancelOrder = async (authFetch, uuid) => {
  const res = await authFetch(`${API_BASE}/orders/${encodeURIComponent(uuid)}/cancel`, {
    method: "POST",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
  });
  if (!res.ok) throw await apiError(res, "Cancelling the order");
  return await res.json();
};
