import { movesByItself } from "../../server/orderStates.js";

/** @typedef {import("../../server/data.js").Order} Order */

/**
 * Where an order stands, in words.
 *
 * @param {Pick<Order, "state" | "expired">} order
 * @param {import("../i18n/dictionary").Dict} t
 */
export const stateText = (order, t) => (order.expired ? t.profile.expired : t.profile.states[order.state]);

/** True for an order that can still be paid on Stripe's page. */
export const isPayable = (/** @type {Pick<Order, "state" | "expired" | "payment">} */ order) =>
  order.payment.method === "stripe" && !order.expired && (order.state === "awaiting_payment" || order.state === "payment_failed");

/**
 * True while an order can change with nobody pressing anything on this page: it is on its way, or it can still be paid,
 * from another tab or by a message from Stripe that comes late, also after one that said the payment had failed.
 */
export const canChange = (/** @type {Pick<Order, "state" | "expired" | "payment">} */ order) =>
  movesByItself(order.state) || isPayable(order);
