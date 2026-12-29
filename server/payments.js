// What takes the money for an order, behind one small interface: a provider has a name and starts one payment. The API
// writes what it answers as a row of the payments table and moves the order on from there (data.js, recordPayment).
//
// The simulation is what runs with no Stripe keys: the card and Swish labels of the checkout, which take no money. With
// keys the customer pays on Stripe's page instead, which answers later and by webhook (stripe.js, checkout.js); its
// payments are rows of the same table.

/**
 * `pending` is a payment whose outcome is not known yet; the order waits. `reference` is the provider's own id for the
 * payment, where it has one.
 *
 * @typedef {{ status: "succeeded" | "failed" | "pending", reference: string | null }} PaymentResult
 */
/**
 * @typedef {object} PaymentProvider
 * @property {string} name  stored with every payment it starts
 * @property {(order: import("./data.js").Order) => PaymentResult | Promise<PaymentResult>} start
 */

/** @type {PaymentProvider} */
export const simulation = {
  name: "simulation",
  start: () => ({ status: "succeeded", reference: null }),
};
