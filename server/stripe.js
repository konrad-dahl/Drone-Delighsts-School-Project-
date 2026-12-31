// The calls to Stripe, over fetch, and the check of the signature on what Stripe sends back. The customer pays on
// Stripe's own page (Checkout), with card or Swish, in SEK: no card number reaches this server. Only test keys are
// accepted, because nothing is delivered and so nobody may be charged.
import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.stripe.com/v1";
/** The version of Stripe's API this code is written for. Without it Stripe answers in the account's own version. */
export const API_VERSION = "2026-12-16.endive";
/** How long one call to Stripe may take: less than the ten seconds the checkout waits for the API. */
const TIMEOUT_MS = 8000;
/** How long a payment page stays open. Stripe allows 30 minutes to 24 hours. */
export const SESSION_LIFETIME_S = 60 * 60;
/** How old a signed message may be, so that one that was caught cannot be sent again later. */
export const SIGNATURE_TOLERANCE_S = 5 * 60;

/** The pages Stripe sends the customer back to. src/site/routes.ts holds the same addresses; a test compares them. */
export const PAGES = {
  sv: { confirmation: "/confirmation", checkout: "/checkout", profile: "/profile" },
  en: { confirmation: "/en/confirmation", checkout: "/en/checkout", profile: "/en/profile" },
};
/** @typedef {"checkout" | "profile"} From  the page a customer leaves to pay, and returns to without having paid */

/** @typedef {keyof typeof PAGES} Lang */
/**
 * A Checkout Session, as far as this code reads it.
 *
 * @typedef {object} Session
 * @property {string} id
 * @property {"open" | "complete" | "expired"} status
 * @property {"paid" | "unpaid" | "no_payment_required"} payment_status
 * @property {string | null} url  the payment page, while the session is open
 * @property {number} amount_total  in öre
 * @property {string} currency
 * @property {{ id: string, status: string } | null} [payment_intent]  filled in by getSession
 */
/** @typedef {{ id: string, status: "pending" | "requires_action" | "succeeded" | "failed" | "canceled" }} Refund */

/** Stripe refused a call or did not answer it. `code` is Stripe's own, and the message holds no key and no payload. */
export class StripeError extends Error {
  /**
   * @param {string} code
   * @param {number} [status]
   */
  constructor(code, status) {
    super(`Stripe: ${code}${status ? ` (${status})` : ""}`);
    this.name = "StripeError";
    this.code = code;
    this.status = status;
  }
}

/**
 * The parameters of a call as Stripe reads them: form fields, nested names in brackets.
 *
 * @param {unknown} value
 * @param {string} name
 * @param {URLSearchParams} form
 */
function addField(value, name, form) {
  if (value === null || typeof value !== "object") {
    form.append(name, String(value));
    return;
  }
  for (const [key, inner] of Object.entries(value)) addField(inner, name ? `${name}[${key}]` : key, form);
}

/**
 * True when `header` (Stripe-Signature) holds a signature of exactly these bytes, made with the endpoint's secret and
 * not too long ago.
 *
 * @param {Buffer} raw  the request body as it arrived
 * @param {string | undefined} header
 * @param {string} secret
 * @param {Date} now
 */
export function signatureMatches(raw, header, secret, now) {
  let time = "";
  /** @type {string[]} */
  const signatures = [];
  for (const part of (header ?? "").split(",")) {
    const [name, value = ""] = part.trim().split("=");
    if (name === "t") time = value;
    else if (name === "v1") signatures.push(value);
  }
  if (!/^\d+$/.test(time) || Math.abs(now.getTime() / 1000 - Number(time)) > SIGNATURE_TOLERANCE_S) return false;
  const expected = createHmac("sha256", secret).update(`${time}.`).update(raw).digest();
  return signatures.some((signature) => {
    const given = Buffer.from(signature, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/**
 * @param {object} options
 * @param {string} options.secretKey
 * @param {string} options.webhookSecret
 * @param {string} options.siteUrl  the site's own origin, without a trailing slash
 * @param {typeof fetch} [options.fetchImpl]  replaces fetch (tests)
 */
export function createStripe({ secretKey, webhookSecret, siteUrl, fetchImpl = fetch }) {
  /**
   * @param {"GET" | "POST"} method
   * @param {string} path
   * @param {{ params?: object, idempotencyKey?: string }} [options]
   * @returns {Promise<any>}
   */
  async function call(method, path, { params, idempotencyKey } = {}) {
    /** @type {Record<string, string>} */
    const headers = { Authorization: `Bearer ${secretKey}`, "Stripe-Version": API_VERSION };
    let body;
    if (params) {
      const form = new URLSearchParams();
      addField(params, "", form);
      body = form.toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    let response;
    let answer;
    try {
      response = await fetchImpl(API + path, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
      answer = await response.json();
    } catch {
      throw new StripeError("no_answer", response?.status);
    }
    if (!response.ok) throw new StripeError(String(answer?.error?.code ?? answer?.error?.type ?? "refused"), response.status);
    return answer;
  }

  const sessionPath = (/** @type {string} */ id) => `/checkout/sessions/${encodeURIComponent(id)}`;

  return {
    /**
     * Opens a payment page for one order. The same order and attempt answer with the same session.
     *
     * @param {import("./data.js").Order} order
     * @param {{ lang: Lang, attempt: number, from?: From, now?: Date }} options
     * @returns {Promise<Session>}
     */
    createSession(order, { lang, attempt, from = "checkout", now = new Date() }) {
      const page = PAGES[lang];
      return call("POST", "/checkout/sessions", {
        idempotencyKey: `checkout-${order.uuid}-${attempt}`,
        params: {
          mode: "payment",
          // Stripe leaves out a method the account does not have, so Swish shows on the page once Stripe has approved it.
          allowed_payment_method_types: ["card", "swish"],
          // The price is in kronor for everybody: Stripe would otherwise offer a visitor abroad another currency.
          adaptive_pricing: { enabled: false },
          locale: lang,
          client_reference_id: order.uuid,
          metadata: { order_uuid: order.uuid },
          payment_intent_data: { metadata: { order_uuid: order.uuid } },
          line_items: order.items.map((item) => ({
            quantity: item.quantity,
            price_data: { currency: "sek", unit_amount: item.price * 100, product_data: { name: item.name } },
          })),
          success_url: `${siteUrl}${page.confirmation}?order=${order.uuid}`,
          cancel_url: `${siteUrl}${page[from]}`,
          expires_at: Math.floor(now.getTime() / 1000) + SESSION_LIFETIME_S,
        },
      });
    },

    /** @returns {Promise<Session>} */
    getSession: (/** @type {string} */ id) => call("GET", `${sessionPath(id)}?expand[]=payment_intent`),

    /** Closes an open payment page, so that nothing can be paid on it. Stripe refuses a session that is not open. */
    expireSession: (/** @type {string} */ id) => /** @type {Promise<Session>} */ (call("POST", `${sessionPath(id)}/expire`)),

    /**
     * Sends the whole payment back.
     *
     * @param {string} paymentIntent
     * @param {string} orderUuid
     * @param {number} attempt
     * @returns {Promise<Refund>}
     */
    createRefund: (paymentIntent, orderUuid, attempt) =>
      call("POST", "/refunds", {
        idempotencyKey: `refund-${orderUuid}-${attempt}`,
        params: { payment_intent: paymentIntent, metadata: { order_uuid: orderUuid } },
      }),

    /**
     * The event in a webhook request, or null when the signature does not hold or what was signed is no event.
     *
     * @param {Buffer} raw
     * @param {string | undefined} signature
     * @returns {{ id: string, type: string, data: { object: any } } | null}
     */
    readEvent(raw, signature, now = new Date()) {
      if (!signatureMatches(raw, signature, webhookSecret, now)) return null;
      try {
        const event = JSON.parse(raw.toString("utf8"));
        return typeof event?.id === "string" && typeof event.type === "string" && event.data?.object ? event : null;
      } catch {
        return null;
      }
    },
  };
}

/** @typedef {ReturnType<typeof createStripe>} Stripe */

/**
 * What the environment says about Stripe: null with neither key, and the simulation stays. Throws, naming the variable,
 * when only one key is set, a key is not a test key or there is no address to send the customer back to.
 *
 * @param {Record<string, string | undefined>} env
 * @param {readonly string[]} allowedOrigins  AUTH_ALLOWED_ORIGINS; the first one is the site unless SITE_URL says otherwise
 */
export function stripeSettings(env, allowedOrigins) {
  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secretKey && !webhookSecret) return null;
  if (!secretKey) throw new Error("STRIPE_WEBHOOK_SECRET is set but STRIPE_SECRET_KEY is not");
  if (!webhookSecret) throw new Error("STRIPE_SECRET_KEY is set but STRIPE_WEBHOOK_SECRET is not");
  if (!/^(sk|rk)_test_/.test(secretKey)) throw new Error("STRIPE_SECRET_KEY must be a test key (sk_test_ or rk_test_)");
  const address = env.SITE_URL?.trim() || allowedOrigins[0];
  if (!address || !/^https?:\/\//.test(address) || !URL.canParse(address)) {
    throw new Error("Stripe needs the site's address: set SITE_URL (or AUTH_ALLOWED_ORIGINS) to the site's origin");
  }
  return { secretKey, webhookSecret, siteUrl: new URL(address).origin };
}
