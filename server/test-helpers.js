// Shared setup of the API tests: a real HTTP server over an in-memory database, a client that talks to it, the Clerk
// kit's own token vectors with a stub in place of api.clerk.com, and a stub in place of api.stripe.com.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { localKeys } from "@konrad-dahl/clerk-kit/core";
import { createApp } from "./app.js";
import { createAuth } from "./auth.js";
import { createCheckout } from "./checkout.js";
import { createCipher, parseKey } from "./cipher.js";
import { createData } from "./data.js";
import { openDatabase, seedProducts } from "./db.js";
import { demoPeople, products } from "./seed.js";
import { createStripe } from "./stripe.js";

export const JANE = demoPeople[0].email;
export const LARS = demoPeople[1].email;
export const MAYA = demoPeople[2].email;

/** An invented DATA_KEY, and the cipher made from it. */
export const DATA_KEY = Buffer.alloc(32, 7).toString("base64");
export const cipher = createCipher(parseKey(DATA_KEY));

/** @typedef {import("@konrad-dahl/clerk-kit/core").Reachability} Reachability */

/** A complete order body for the dishes with ids 1 and 2 (45 and 99 on the seeded menu). */
export function orderBody(overrides = {}) {
  return {
    items: [
      { productId: 1, quantity: 2 },
      { productId: 2, quantity: 1 },
    ],
    delivery: {
      fullName: "Jane Drone",
      phone: "0731430121",
      streetAddress: "Flightpath Street 42",
      apartment: "3B",
      postalCode: "112 23",
      city: "Stockholm",
    },
    payment: { method: "card", cardLast4: "4242" },
    deliveryNote: "Ring twice",
    ...overrides,
  };
}

/**
 * @typedef {object} ApiOptions
 * @property {Record<string, string | undefined>} [env]
 * @property {typeof fetch} [fetchImpl]
 * @property {import("jose").JWTVerifyGetKey} [keys]
 * @property {Date} [now]
 * @property {import("./payments.js").PaymentProvider} [provider]
 * @property {typeof fetch} [stripe]  stands in for api.stripe.com and turns payment on Stripe's page on
 * @property {string} [siteUrl]  where Stripe sends the customer back to
 * @property {Parameters<typeof createApp>[0]["limits"]} [limits]  the request limits; the API's own unless given
 * @property {string} [file]  the database file; in memory unless given
 */
/** @typedef {Awaited<ReturnType<typeof startApi>>} Api */

/**
 * Starts the API on a free port. `env` picks the sign-in mode; the default is demo mode.
 *
 * @param {ApiOptions} [options]
 */
export async function startApi({ env = { AUTH_MODE: "demo" }, fetchImpl, keys, now, provider, stripe, siteUrl, limits, file = ":memory:" } = {}) {
  const db = openDatabase(file, cipher);
  seedProducts(db, products);
  const data = createData(db, cipher);
  /** @type {string[]} */
  const lines = [];
  /** @type {string[]} */
  const authLines = [];
  const auth = createAuth({ data, env, fetchImpl, keys, now, log: (line) => authLines.push(line) });
  /** @type {string[]} */
  const paymentLines = [];
  const checkout = stripe
    ? createCheckout({
        data,
        stripe: createStripe({ ...STRIPE, siteUrl: siteUrl ?? STRIPE.siteUrl, fetchImpl: stripe }),
        log: (line) => paymentLines.push(line),
      })
    : null;
  const server = createServer(createApp({ data, auth, provider, checkout, limits, log: (line) => lines.push(line) }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const url = `http://127.0.0.1:${portOf(server)}`;

  /**
   * `as` names a demo person; `token` a Bearer token; `body` is sent as JSON. Returns status, headers, parsed JSON and raw text.
   *
   * @param {string} method
   * @param {string} path
   * @param {{ as?: string, token?: string, body?: unknown, headers?: Record<string, string>, raw?: string }} [options]
   */
  async function call(method, path, { as, token, body, headers = {}, raw } = {}) {
    const init = { method, headers: { ...headers }, body: /** @type {string | undefined} */ (undefined) };
    if (as) init.headers["X-Demo-User"] = as;
    if (token) init.headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) {
      init.headers["Content-Type"] ??= "application/json";
      init.body = JSON.stringify(body);
    }
    if (raw !== undefined) init.body = raw;
    const response = await fetch(url + path, init);
    const text = await response.text();
    /** @type {any} the parsed answer, whose shape each test asserts */
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // an empty body or a non-JSON answer
    }
    return { status: response.status, headers: response.headers, json, text };
  }

  return {
    url,
    db,
    data,
    lines,
    authLines,
    paymentLines,
    checkout,
    call,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve(undefined);
        });
        server.closeAllConnections();
      }),
  };
}

/** The port a listening server got. */
export function portOf(/** @type {import("node:net").Server} */ server) {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("the server has no port");
  return address.port;
}

// ---- Clerk mode ------------------------------------------------------------------------------------------------

const vectorsFile = new URL("../node_modules/@konrad-dahl/clerk-kit/contract/token.vectors.json", import.meta.url);
/**
 * @type {{ issuer: string, allowedOrigins: string[], now: number, jwks: import("jose").JSONWebKeySet,
 *   cases: { name: string, token: string, expect: { ok: boolean } }[] }}
 */
export const vectors = JSON.parse(readFileSync(vectorsFile, "utf8"));

/** The token of one of the kit's cases, by its name. */
export function vectorToken(/** @type {string} */ name) {
  const found = vectors.cases.find((c) => c.name === name);
  if (!found) throw new Error(`no token case named "${name}"`);
  return found.token;
}

export const validToken = vectorToken("a valid token");
export const CLERK_ID = "user_2abc"; // the `sub` of the kit's valid tokens

/** The publishable key whose Frontend API is the vectors' issuer. */
const publishableKey = `pk_test_${Buffer.from(`${new URL(vectors.issuer).host}$`).toString("base64")}`;

export const clerkEnv = {
  AUTH_MODE: "clerk",
  NODE_ENV: "production",
  CLERK_PUBLISHABLE_KEY: publishableKey,
  CLERK_SECRET_KEY: "sk_test_stub",
  AUTH_ALLOWED_ORIGINS: vectors.allowedOrigins.join(","),
};

/** Clerk's user as the backend API answers it. */
export const clerkUser = (overrides = {}) => ({
  id: CLERK_ID,
  first_name: "Ada",
  username: null,
  primary_email_address_id: "idn_1",
  email_addresses: [{ id: "idn_1", email_address: "ada@example.com", verification: { status: "verified" } }],
  ...overrides,
});

/**
 * A stand-in for fetch that answers the two calls the API makes to api.clerk.com.
 *
 * @param {{ profile?: ReturnType<typeof clerkUser>, deleteStatus?: number, profileStatus?: number,
 *   others?: Record<string, number> }} [options]
 */
export function clerkStub({ profile = clerkUser(), deleteStatus = 200, profileStatus = 200, others = {} } = {}) {
  // `others` maps another Clerk id to the status Clerk answers for it (200 exists, 404 gone); unlisted ids exist.
  /** @type {{ url: string, method: string, authorization: string | null }[]} */
  const calls = [];
  const state = { profile, deleteStatus, profileStatus, others, calls };
  const fetchStub = async (/** @type {string | URL | Request} */ url, /** @type {RequestInit} */ init = {}) => {
    const method = init.method ?? "GET";
    state.calls.push({ url: String(url), method, authorization: new Headers(init.headers).get("authorization") });
    if (String(url) === `https://api.clerk.com/v1/users/${CLERK_ID}`) {
      if (method === "DELETE") return new Response(null, { status: state.deleteStatus });
      return state.profileStatus === 200 ? Response.json(state.profile) : new Response(null, { status: state.profileStatus });
    }
    const other = String(url).match(/^https:\/\/api\.clerk\.com\/v1\/users\/([^/]+)$/);
    if (other && method === "GET") {
      const status = state.others[decodeURIComponent(other[1])] ?? 200;
      return status === 200 ? Response.json({ id: other[1] }) : new Response(null, { status });
    }
    throw new Error(`the stub does not answer ${method} ${url}`);
  };
  return Object.assign(fetchStub, { state });
}

/**
 * The options that put the API into Clerk mode with the kit's key set and fixed clock.
 *
 * @param {ReturnType<typeof clerkStub>} stub
 */
export function clerkOptions(stub) {
  return { env: clerkEnv, fetchImpl: stub, keys: localKeys(vectors.jwks), now: new Date(vectors.now * 1000) };
}

// ---- Stripe ----------------------------------------------------------------------------------------------------

/** Invented settings in the shape of Stripe's test keys. */
export const STRIPE = { secretKey: "sk_test_stub", webhookSecret: "whsec_stub", siteUrl: "https://shop.example" };

/** The Stripe-Signature header Stripe would send with these bytes. */
export function stripeSignature(
  /** @type {string} */ body,
  { secret = STRIPE.webhookSecret, time = Math.floor(Date.now() / 1000) } = {},
) {
  return `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`;
}

/**
 * A session as the stub holds it.
 *
 * @typedef {import("./stripe.js").Session & { form: Record<string, string> }} StubSession
 */

/**
 * A stand-in for fetch that answers as api.stripe.com does for the calls the API makes: Checkout Sessions, closing one,
 * and refunds, with idempotency keys. `pay`, `process` and `decline` do what a customer does on the payment page.
 */
export function stripeStub() {
  /** @type {Map<string, StubSession>} */
  const sessions = new Map();
  /** @type {Map<string, unknown>} what was answered, by idempotency key */
  const answered = new Map();
  /** @type {{ method: string, path: string, form: Record<string, string>, key: string | null, authorization: string | null, version: string | null }[]} */
  const calls = [];
  const state = {
    /** No answer from Stripe at all. */
    down: false,
    /** How long each answer takes, so that requests sent at the same moment really overlap. */
    delayMs: 0,
    /** The status a new refund gets. */
    refundStatus: "succeeded",
    /** The error code Stripe answers a refund with, when it refuses it. */
    refundError: "",
    /**
     * Runs once a refund is made and before the call is answered; a throw loses the answer.
     *
     * @type {((refund: { id: string, status: string }) => unknown) | null}
     */
    onRefund: null,
  };
  let refunds = 0;

  const refused = (/** @type {string} */ code, status = 400) => Response.json({ error: { code } }, { status });

  const fetchStub = async (/** @type {string | URL | Request} */ input, /** @type {RequestInit} */ init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const path = url.pathname.replace("/v1", "");
    const form = Object.fromEntries(new URLSearchParams(String(init.body ?? "")));
    const headers = new Headers(init.headers);
    const key = headers.get("idempotency-key");
    calls.push({ method, path, form, key, authorization: headers.get("authorization"), version: headers.get("stripe-version") });
    if (url.origin !== "https://api.stripe.com") throw new Error(`the stub does not answer ${url}`);
    if (state.delayMs) await new Promise((resolve) => setTimeout(resolve, state.delayMs));
    if (state.down) throw new TypeError("fetch failed");
    if (key && answered.has(key)) return Response.json(answered.get(key));

    if (method === "POST" && path === "/checkout/sessions") {
      if (form["payment_method_types[0]"]) return refused("parameter_unknown");
      let total = 0;
      for (let i = 0; form[`line_items[${i}][quantity]`]; i++) {
        total += Number(form[`line_items[${i}][quantity]`]) * Number(form[`line_items[${i}][price_data][unit_amount]`]);
      }
      const id = `cs_test_${sessions.size + 1}`;
      sessions.set(id, {
        id,
        status: "open",
        payment_status: "unpaid",
        url: `https://checkout.stripe.com/c/pay/${id}`,
        amount_total: total,
        currency: "sek",
        payment_intent: null,
        form,
      });
      if (key) answered.set(key, sessions.get(id));
      return Response.json(sessions.get(id));
    }
    const at = path.match(/^\/checkout\/sessions\/([^/]+)(\/expire)?$/);
    if (at) {
      const session = sessions.get(at[1]);
      if (!session) return refused("resource_missing", 404);
      if (!at[2]) return Response.json(session);
      if (session.status !== "open") return refused("checkout_session_not_open");
      Object.assign(session, { status: "expired", url: null });
      return Response.json(session);
    }
    if (method === "POST" && path === "/refunds") {
      if (state.refundError) return refused(state.refundError);
      const refund = { id: `re_test_${++refunds}`, status: state.refundStatus };
      if (key) answered.set(key, refund);
      await state.onRefund?.(refund);
      return Response.json(refund);
    }
    throw new Error(`the stub does not answer ${method} ${url}`);
  };

  /** The session with this id, or the latest. */
  const session = (/** @type {string | undefined} */ id = undefined) => {
    const found = sessions.get(id ?? [...sessions.keys()].at(-1) ?? "");
    if (!found) throw new Error(`no session ${id}`);
    return found;
  };
  const finish = (/** @type {string | undefined} */ id, /** @type {"paid" | "unpaid"} */ paid, /** @type {string} */ intent) => {
    const s = session(id);
    Object.assign(s, {
      status: "complete",
      url: null,
      payment_status: paid,
      payment_intent: { id: s.id.replace("cs_", "pi_"), status: intent },
    });
    return s;
  };

  return Object.assign(fetchStub, {
    state,
    calls,
    sessions,
    session,
    pay: (/** @type {string | undefined} */ id = undefined) => finish(id, "paid", "succeeded"),
    /** A Swish payment that has been started and not yet answered. */
    process: (/** @type {string | undefined} */ id = undefined) => finish(id, "unpaid", "processing"),
    /** A Swish payment that was turned down. */
    decline: (/** @type {string | undefined} */ id = undefined) => finish(id, "unpaid", "requires_payment_method"),
    refundCalls: () => calls.filter((call) => call.path === "/refunds"),
  });
}
