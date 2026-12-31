// Payment on Stripe's page, for one order at a time: opening the page, cancelling and refunding, what the signed webhook
// says, and the question the sweep asks about a payment that has been silent. Nothing here listens to the browser about
// whether money arrived: only a signed message from Stripe, or Stripe's answer to a question, does that.
import { HttpError } from "./http.js";
import { StripeError } from "./stripe.js";

/** @typedef {import("./data.js").Order} Order */
/** @typedef {import("./stripe.js").Session} Session */
/** @typedef {import("./stripe.js").Lang} Lang */

const PROVIDER = "stripe";

const unavailable = () => new HttpError(502, "payment_unavailable", "The payment service did not answer. Please try again.");
const expired = () => new HttpError(409, "payment_expired", "The time to pay for this order has run out. Nothing was charged.");
const notCancellable = () => new HttpError(409, "not_cancellable", "This order cannot be cancelled.");

/**
 * @param {object} options
 * @param {ReturnType<import("./data.js").createData>} options.data
 * @param {import("./stripe.js").Stripe} options.stripe
 * @param {(line: string) => void} [options.log]  order numbers, event ids and codes, never anything about a person
 */
export function createCheckout({ data, stripe, log = (line) => console.log(`[payments] ${line}`) }) {
  /** @type {Map<number, Promise<unknown>>} */
  const queues = new Map();

  /**
   * Runs `work` after everything already under way for this order, so that two presses cannot open two payment pages
   * and a cancellation does not cross one that is being opened.
   *
   * @template T
   * @param {number} orderId
   * @param {() => Promise<T>} work
   * @returns {Promise<T>}
   */
  function withOrder(orderId, work) {
    const next = (queues.get(orderId) ?? Promise.resolve()).then(work);
    const settled = next.catch(() => {});
    queues.set(orderId, settled);
    settled.then(() => {
      if (queues.get(orderId) === settled) queues.delete(orderId);
    });
    return next;
  }

  /** A call to Stripe whose failure the customer can only answer by trying again. */
  async function ask(/** @type {string} */ what, /** @type {number} */ orderId, /** @type {() => Promise<any>} */ call) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof StripeError)) throw error;
      log(`${what} failed for order ${orderId}: ${error.message}`);
      throw unavailable();
    }
  }

  /** True when a session's money is what the payment row asked for. */
  function rightAmount(/** @type {Session} */ session, /** @type {{ amount: number, orderId: number }} */ payment) {
    if (session.currency === "sek" && session.amount_total === payment.amount * 100) return true;
    log(`order ${payment.orderId}: Stripe's amount is not the order's, so it is not counted as paid`);
    return false;
  }

  /** What Stripe's answer about a session makes of its payment, or null while the outcome is open. */
  function outcomeOf(/** @type {Session} */ session) {
    if (session.status === "expired") return "failed";
    if (session.status !== "complete") return null;
    if (session.payment_status === "paid") return "succeeded";
    // A Swish payment that was started and then turned down.
    return session.payment_intent?.status === "requires_payment_method" ? "failed" : null;
  }

  /** Writes the outcome of the session a pending payment waits for. */
  function settle(/** @type {Session} */ session, /** @type {{ amount: number, orderId: number, reference: string }} */ payment) {
    const outcome = outcomeOf(session);
    if (outcome === "failed" || (outcome === "succeeded" && rightAmount(session, payment))) {
      data.settlePayment(payment.reference, outcome);
    }
  }

  /**
   * The address of the payment page for one of a person's orders, or null when there is nothing to pay: it is paid,
   * cancelled, or Stripe is still at work on it. An open page is handed out again; a closed or failed one is replaced,
   * so an order never has two pages that can be paid. From the account page an order whose time to pay has run out is
   * refused; the checkout, which holds the same basket, opens it again.
   *
   * @param {number} userId
   * @param {Order} placed
   * @param {Lang} lang
   * @param {import("./stripe.js").From} [from]
   * @returns {Promise<string | null>}
   */
  const pay = (userId, placed, lang, from = "checkout") =>
    withOrder(placed.id, async () => {
      const current = () => data.getOrder(userId, placed.uuid);
      let order = current();
      if (order?.payment.method !== PROVIDER) return null;
      if (order.state !== "awaiting_payment" && order.state !== "payment_failed") return null;

      const open = data.openPayment(order.id);
      if (open) {
        const session = /** @type {Session} */ (await ask("reading the payment page", order.id, () => stripe.getSession(open.reference)));
        if (session.status === "open") return session.url;
        // A completed one is left to the webhook or the sweep.
        if (session.status === "complete" && outcomeOf(session) !== "failed") return null;
        data.settlePayment(open.reference, "failed");
        if (from === "profile" && session.status === "expired") throw expired();
      }

      order = current();
      if (from === "profile" && order?.expired) throw expired();
      if (order?.state === "payment_failed") {
        data.moveOrder(order.id, "awaiting_payment");
        order = current();
      }
      if (order?.state !== "awaiting_payment") return null;

      let session;
      try {
        session = await stripe.createSession(order, { lang, from, attempt: data.paymentCount(order.id, "failed") });
      } catch (error) {
        if (!(error instanceof StripeError)) throw error;
        log(`opening the payment page failed for order ${order.id}: ${error.message}`);
        // Its address never reached anyone, so whatever Stripe made cannot be paid. The next try is a new attempt.
        data.recordPayment(order.id, { provider: PROVIDER, status: "failed", reference: null });
        throw unavailable();
      }
      data.recordPayment(order.id, { provider: PROVIDER, status: "pending", reference: session.id });
      return session.url;
    });

  /** Sends a paid order's money back and marks the order refunded. */
  async function refund(/** @type {Order} */ order) {
    const paid = data.paidPayment(order.id);
    if (!paid) throw notCancellable();
    const session = /** @type {Session} */ (await ask("reading the payment", order.id, () => stripe.getSession(paid.reference)));
    const intent = session.payment_intent?.id;
    if (!intent) throw unavailable();

    let answer;
    try {
      answer = await stripe.createRefund(intent, order.uuid, data.paymentCount(order.id, "failed"));
    } catch (error) {
      if (!(error instanceof StripeError)) throw error;
      // Sent back already, from Stripe's dashboard or by a call whose answer was lost.
      if (error.code === "charge_already_refunded") {
        data.recordRefund(order.id, null);
        return;
      }
      log(`the refund failed for order ${order.id}: ${error.message}`);
      throw unavailable();
    }
    if (answer.status === "failed" || answer.status === "canceled") {
      log(`Stripe did not refund order ${order.id}: ${answer.status}`);
      data.recordFailedRefund(order.id, answer.id);
      throw unavailable();
    }
    // Stripe has taken the refund on. A Swish refund is pending for a while; one that fails later arrives by webhook,
    // which may even be here before this answer.
    if (!data.recordRefund(order.id, answer.id)) {
      log(`Stripe did not refund order ${order.id}: failed`);
      throw unavailable();
    }
  }

  /**
   * Cancels one of a person's orders: an unpaid one is closed, so that it cannot be paid afterwards, and a paid one is
   * refunded. Once the drone has taken off it is too late. Cancelling twice changes nothing.
   *
   * @param {number} userId
   * @param {string} key  the order's uuid or number
   * @returns {Promise<Order | null>}  null when this person has no such order
   */
  async function cancel(userId, key) {
    const found = data.getOrder(userId, key);
    if (!found) return null;
    if (found.payment.method !== PROVIDER) throw notCancellable();

    return withOrder(found.id, async () => {
      const current = () => data.getOrder(userId, found.uuid);
      let order = current();
      // Nothing is left to do here for one whose refund failed: that money is sent back by hand.
      if (!order || order.state === "cancelled" || order.state === "refunded" || order.state === "refund_failed") return order;
      if (order.state === "in_flight" || order.state === "delivered") {
        throw new HttpError(409, "too_late", "The drone has taken off, so the order can no longer be cancelled.");
      }

      const open = data.openPayment(order.id);
      if (open) {
        let session;
        try {
          session = await stripe.expireSession(open.reference);
        } catch (error) {
          if (!(error instanceof StripeError)) throw error;
          // Not open any more: find out what became of it.
          session = /** @type {Session} */ (await ask("closing the payment page", order.id, () => stripe.getSession(open.reference)));
        }
        if (session.status === "open") throw unavailable();
        settle(session, open);
        if (session.status === "complete" && data.openPayment(order.id)) {
          throw new HttpError(409, "payment_processing", "The payment is still being processed. Try again in a moment.");
        }
      }

      order = current();
      if (!order) return null;
      if (order.state === "awaiting_payment" || order.state === "payment_failed") data.cancelOrder(order.id);
      else await refund(order);
      return current();
    });
  }

  /**
   * Closes the payment pages a person still has open, before their data is deleted. A failure is logged and the
   * deletion goes on.
   *
   * @param {number} userId
   */
  async function closePaymentPages(userId) {
    for (const payment of data.openPaymentsOf(userId)) {
      await withOrder(payment.orderId, async () => {
        try {
          await stripe.expireSession(payment.reference);
        } catch (error) {
          if (!(error instanceof StripeError)) throw error;
          log(`closing the payment page failed for order ${payment.orderId}: ${error.message}`);
        }
      });
    }
  }

  /**
   * One webhook request. An event id is taken once, however often Stripe sends it, and is noted together with what it
   * changes, so that one whose handling failed is taken again.
   *
   * @param {Buffer} raw  the body as it arrived
   * @param {string | undefined} signature  the Stripe-Signature header
   */
  function receive(raw, signature) {
    const event = stripe.readEvent(raw, signature);
    if (!event) throw new HttpError(400, "invalid_signature", "The signature does not match.");
    const object = event.data.object;

    /** @type {import("./data.js").Change | null} */
    let change = null;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        // A completed session of a payment that is still on its way says "unpaid"; a later event says how it went.
        const payment = object.payment_status === "paid" ? data.paymentByReference(object.id) : null;
        if (payment && rightAmount(object, payment)) change = { session: object.id, status: "succeeded" };
        break;
      }
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired":
        change = { session: object.id, status: "failed" };
        break;
      case "refund.failed":
      case "refund.updated":
        if (object.status === "failed" || object.status === "canceled") {
          // createRefund puts the order's uuid on the refund.
          const uuid = object.metadata?.order_uuid;
          change = { failedRefund: object.id, orderUuid: typeof uuid === "string" ? uuid : null };
        }
        break;
    }

    const { failedRefundOf, byHand } = data.receiveEvent(event, change);
    if (failedRefundOf !== null) {
      log(`Stripe could not refund order ${failedRefundOf}: ${byHand ? "it has to be done by hand" : "the order stays as it was"}`);
    }
  }

  /**
   * Asks Stripe about every payment that was started before `cutoff` and has not been heard of since.
   *
   * @param {string} cutoff  an ISO time
   */
  async function askAboutStuck(cutoff) {
    const stuck = data.stuckPayments(cutoff);
    for (const payment of stuck) {
      try {
        await withOrder(payment.orderId, async () => {
          const session = await stripe.getSession(payment.reference);
          settle(session, payment);
        });
      } catch (error) {
        log(`asking about order ${payment.orderId} failed: ${error instanceof StripeError ? error.message : "error"}`);
      }
    }
    return stuck.length;
  }

  return { pay, cancel, closePaymentPages, receive, askAboutStuck };
}

/** @typedef {ReturnType<typeof createCheckout>} Checkout */
