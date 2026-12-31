// The request handler: a route table over node:http. Products and health are public; every other route needs a
// signed-in person, and every query that follows takes that person's id from the session. Every request is counted
// against its address, and a signed-in one against its person too (rateLimit.js).
import { performance } from "node:perf_hooks";
import { AuthError } from "@konrad-dahl/clerk-kit/core";
import { publicUser } from "./data.js";
import { HttpError, readBody, readJson, sendJson } from "./http.js";
import { describeError } from "./log.js";
import { simulation } from "./payments.js";
import { clientAddress, createRateLimit, PER_ADDRESS, PER_PERSON, WINDOW_MS } from "./rateLimit.js";
import { validateOrder, validatePay, validateProfile } from "./validate.js";

export const BODY_LIMIT = 16 * 1024;
export const MAX_ORDERS_PER_PERSON = 100;
/** A webhook message is a whole object of Stripe's, larger than anything the site sends. */
export const WEBHOOK_BODY_LIMIT = 256 * 1024;
export const AUTH_HEALTH_TTL_MS = 30_000;

/** What an `Idempotency-Key` header may hold. */
const REQUEST_KEY = /^[A-Za-z0-9-]{16,64}$/;

/**
 * True when a stored order holds these dishes in these quantities, in any order. Names are left out: an order keeps them
 * in the language it was bought in.
 *
 * @param {{ productId: number, quantity: number }[]} stored
 * @param {{ productId: number, quantity: number }[]} sent
 */
const sameDishes = (stored, sent) => {
  const mark = (/** @type {{ productId: number, quantity: number }[]} */ lines) =>
    lines.map((line) => `${line.productId}x${line.quantity}`).sort().join();
  return mark(stored) === mark(sent);
};

const SAFE_METHODS = new Set(["GET", "HEAD"]);
const METHODS = /** @type {const} */ (["GET", "PUT", "POST", "DELETE"]);

/** @typedef {import("node:http").IncomingMessage} IncomingMessage */
/** @typedef {import("node:http").ServerResponse} ServerResponse */
/** @typedef {{ status: number, body: unknown, headers?: Record<string, string> }} Answer */
/** @typedef {{ req: IncomingMessage, user: import("./data.js").Person, params: string[] }} Context  `user` is set on every route that is not public */
/** @typedef {(context: Context) => Answer | Promise<Answer>} Handler */
/**
 * `quiet` leaves a request that went well out of the log: the health checks, asked every half minute.
 *
 * @typedef {{ name: string, pattern: RegExp, public?: boolean, quiet?: boolean }
 *   & { [M in typeof METHODS[number]]?: Handler }} Route
 */

/**
 * @param {object} options
 * @param {ReturnType<import("./data.js").createData>} options.data
 * @param {ReturnType<import("./auth.js").createAuth>} options.auth
 * @param {import("./payments.js").PaymentProvider} [options.provider]  takes the money; the simulation unless another is given
 * @param {import("./checkout.js").Checkout | null} [options.checkout]  payment on Stripe's page, in place of the provider
 * @param {(line: string) => void} [options.log]  one line per request (but a health check that went well), with no body,
 *   query string or token in it
 * @param {{ perAddress?: number, perPerson?: number, windowMs?: number }} [options.limits]  requests in one window
 */
export function createApp({
  data,
  auth,
  provider = simulation,
  checkout = null,
  log = (line) => console.log(`${new Date().toISOString()} ${line}`),
  limits: { perAddress = PER_ADDRESS, perPerson = PER_PERSON, windowMs = WINDOW_MS } = {},
}) {
  const addressLimit = createRateLimit({ limit: perAddress, windowMs });
  const personLimit = createRateLimit({ limit: perPerson, windowMs });

  const answer = (/** @type {number} */ status, /** @type {unknown} */ body, /** @type {Record<string, string>} */ headers = {}) => ({
    status,
    body,
    headers,
  });

  // /api/health/auth is public and reaches Clerk, so callers within the same 30 seconds share one answer.
  /** @type {{ at: number, promise: ReturnType<typeof auth.health> } | null} */
  let authHealth = null;
  const cachedAuthHealth = () => {
    const now = Date.now();
    if (!authHealth || now - authHealth.at >= AUTH_HEALTH_TTL_MS) {
      const entry = { at: now, promise: auth.health() };
      entry.promise.catch(() => {
        if (authHealth === entry) authHealth = null;
      });
      authHealth = entry;
    }
    return authHealth.promise;
  };

  /** Everything this site holds about one person: their rows, and what is kept in memory before there are any. */
  const deleteSiteData = async (/** @type {import("./data.js").Person} */ user) => {
    if (user.id !== null) {
      // An order that is gone must not be paid afterwards.
      await checkout?.closePaymentPages(user.id);
      data.deletePerson(user.id);
    }
    auth.forget(user);
  };

  /** An order as it is now, with the address of its payment page while it can be paid. */
  const toPay = async (
    /** @type {import("./checkout.js").Checkout} */ hosted,
    /** @type {number} */ userId,
    /** @type {import("./data.js").Order} */ order,
    /** @type {"sv" | "en" | undefined} */ lang,
    /** @type {import("./stripe.js").From} */ from = "checkout",
  ) => {
    const checkoutUrl = await hosted.pay(userId, order, lang ?? "sv", from);
    return { ...data.getOrder(userId, order.uuid), checkoutUrl };
  };

  /** The routes that exist only with payment on Stripe's page. */
  const stripeRoutes = (/** @type {import("./checkout.js").Checkout} */ hosted) =>
    /** @type {Route[]} */ ([
      {
        // Pays for an order that is already placed. It writes no order: it answers with that order's one payment page.
        name: "/api/orders/:id/pay",
        pattern: /^\/api\/orders\/([^/]+)\/pay$/,
        POST: async ({ req, user, params }) => {
          const checked = validatePay(await readJson(req, BODY_LIMIT));
          if (!checked.ok) return answer(400, { error: "invalid_request", fields: checked.fields });
          const order = user.id === null ? null : data.getOrder(user.id, params[0]);
          if (user.id === null || !order) return answer(404, { error: "not_found" });
          return answer(200, await toPay(hosted, user.id, order, checked.value.lang, "profile"));
        },
      },
      {
        name: "/api/orders/:id/cancel",
        pattern: /^\/api\/orders\/([^/]+)\/cancel$/,
        POST: async ({ req, user, params }) => {
          req.resume();
          const order = user.id === null ? null : await hosted.cancel(user.id, params[0]);
          return order ? answer(200, order) : answer(404, { error: "not_found" });
        },
      },
      {
        // Stripe calls this, with no session: the signature over the body as it arrived is what lets it in.
        name: "/api/stripe/webhook",
        pattern: /^\/api\/stripe\/webhook$/,
        public: true,
        POST: async ({ req }) => {
          const signature = req.headers["stripe-signature"];
          hosted.receive(await readBody(req, WEBHOOK_BODY_LIMIT), typeof signature === "string" ? signature : undefined);
          return answer(200, { received: true });
        },
      },
    ]);

  /** @type {Route[]} */
  const routes = [
    {
      name: "/api/products",
      pattern: /^\/api\/products$/,
      public: true,
      GET: () => answer(200, data.listProducts(), { "Cache-Control": "public, max-age=60" }),
    },
    {
      name: "/api/products/:id",
      pattern: /^\/api\/products\/([^/]+)$/,
      public: true,
      GET: ({ params }) => {
        const product = /^\d{1,9}$/.test(params[0]) ? data.getProduct(Number(params[0])) : null;
        return product ? answer(200, product, { "Cache-Control": "public, max-age=60" }) : answer(404, { error: "not_found" });
      },
    },
    {
      name: "/api/health",
      pattern: /^\/api\/health$/,
      public: true,
      quiet: true,
      // Without its database the API can serve nothing, so health reads from it.
      GET: () => {
        try {
          data.ping();
        } catch (error) {
          log(`database check failed ${describeError(error)}`);
          return answer(503, { status: "unavailable" });
        }
        // `payments` tells the checkout that the customer pays on Stripe's page.
        return answer(200, checkout ? { status: "ok", payments: "stripe" } : { status: "ok" });
      },
    },
    {
      name: "/api/health/auth",
      pattern: /^\/api\/health\/auth$/,
      public: true,
      quiet: true,
      GET: async () => {
        const health = await cachedAuthHealth();
        return answer(health.ok ? 200 : 503, health);
      },
    },
    {
      name: "/api/users/me",
      pattern: /^\/api\/users\/me$/,
      GET: ({ user }) => answer(200, publicUser(user)),
      PUT: async ({ req, user }) => {
        const checked = validateProfile(await readJson(req, BODY_LIMIT));
        if (!checked.ok) return answer(400, { error: "invalid_request", fields: checked.fields });
        return answer(200, publicUser(data.updateProfile(auth.ensureRow(user).id, checked.value)));
      },
      DELETE: async ({ user }) => {
        await deleteSiteData(user);
        try {
          await auth.deleteIdentity(user);
        } catch (error) {
          log(`identity deletion failed ${error instanceof AuthError ? error.code : "error"}`);
          return answer(502, {
            error: "identity_not_deleted",
            message: "Your data is deleted, but the sign-in account could not be removed. Please try again.",
          });
        }
        return answer(200, { deleted: true });
      },
    },
    {
      // This site's data only: the shared sign-in stays, and nothing is asked of Clerk.
      name: "/api/users/me/data",
      pattern: /^\/api\/users\/me\/data$/,
      DELETE: async ({ user }) => {
        await deleteSiteData(user);
        return answer(200, { deleted: true });
      },
    },
    {
      name: "/api/users/me/export",
      pattern: /^\/api\/users\/me\/export$/,
      GET: ({ user }) =>
        answer(200, data.exportUser(user), { "Content-Disposition": 'attachment; filename="drone-delights-data.json"' }),
    },
    {
      name: "/api/orders",
      pattern: /^\/api\/orders$/,
      GET: ({ user }) => answer(200, user.id === null ? [] : data.listOrders(user.id)),
      POST: async ({ req, user }) => {
        const body = await readJson(req, BODY_LIMIT);
        const key = req.headers["idempotency-key"];
        // An order already placed may name a dish that has left the menu since; sent again, it is still answered.
        const sentBefore = typeof key === "string" && user.id !== null && data.orderByRequestKey(user.id, key) !== null;
        const checked = validateOrder(body, (id) => sentBefore || data.getProduct(id) !== null, { hosted: checkout !== null });
        if (!checked.ok) return answer(400, { error: "invalid_request", fields: checked.fields });
        if (key !== undefined && (typeof key !== "string" || !REQUEST_KEY.test(key))) {
          return answer(400, { error: "invalid_request", fields: { "Idempotency-Key": "must be 16 to 64 letters, digits or hyphens" } });
        }
        const { id } = auth.ensureRow(user);
        // The same order sent again. Nothing is awaited from here to the write, so two sends cannot both miss it.
        const placed = key ? data.orderByRequestKey(id, key) : null;
        if (placed) {
          // A key names one basket. Answering another one with this order would pass for having taken it.
          if (!sameDishes(placed.items, checked.value.lines)) {
            return answer(422, { error: "key_reused", message: "This key has placed another order. Nothing has been ordered." });
          }
          const body = checkout ? await toPay(checkout, id, placed, checked.value.lang) : placed;
          return answer(200, body, { Location: `/api/orders/${placed.uuid}` });
        }
        if (data.orderCount(id) >= MAX_ORDERS_PER_PERSON) {
          return answer(429, { error: "too_many_orders", message: "This account has reached its order limit." });
        }
        // Nobody is charged a total other than the one they were shown. An order already placed was answered above.
        const { expectedTotal, lines } = checked.value;
        if (expectedTotal !== undefined && expectedTotal !== data.totalOf(lines)) {
          return answer(409, { error: "price_changed", message: "The prices have changed. Nothing has been ordered." });
        }
        // Written before the payment is started, so the same order sent again meanwhile finds it.
        const order = data.createOrder(id, checked.value, key);
        const location = { Location: `/api/orders/${order.uuid}` };
        if (checkout) return answer(201, await toPay(checkout, id, order, checked.value.lang), location);
        const result = await provider.start(order);
        data.recordPayment(order.id, { ...result, provider: provider.name });
        return answer(201, data.getOrder(id, order.uuid), location);
      },
    },
    {
      name: "/api/orders/:id",
      pattern: /^\/api\/orders\/([^/]+)$/,
      GET: ({ user, params }) => {
        const order = user.id === null ? null : data.getOrder(user.id, params[0]);
        return order ? answer(200, order) : answer(404, { error: "not_found" });
      },
    },
    ...(checkout ? stripeRoutes(checkout) : []),
  ];

  const methodsOf = (/** @type {Route} */ route) => METHODS.filter((m) => route[m]);

  /** The answer to a caller who has used up a window; `wait` is the seconds left of it. */
  function tooMany(/** @type {IncomingMessage} */ req, /** @type {ServerResponse} */ res, /** @type {number} */ wait) {
    req.resume();
    const body = { error: "too_many_requests", message: "Too many requests. Please wait a moment." };
    return sendJson(res, 429, body, { "Retry-After": String(wait) });
  }

  /** A write that rides on a cookie (no Bearer token, no demo header) must come from this site, never from another page or a sibling subdomain. */
  function crossSiteWrite(/** @type {IncomingMessage} */ req) {
    if (SAFE_METHODS.has(req.method ?? "")) return false;
    if (typeof req.headers.authorization === "string" || typeof req.headers["x-demo-user"] === "string") return false;
    const site = req.headers["sec-fetch-site"];
    if (typeof site === "string" && site !== "same-origin" && site !== "none") return true;
    const origin = req.headers.origin;
    if (typeof origin !== "string") return false;
    if (auth.allowedOrigins.includes(origin)) return false;
    try {
      return new URL(origin).host !== req.headers.host;
    } catch {
      return true;
    }
  }

  return async function handle(/** @type {IncomingMessage} */ req, /** @type {ServerResponse} */ res) {
    const started = performance.now();
    let routeName = "unmatched";
    let quiet = false;
    res.on("finish", () => {
      if (quiet && res.statusCode < 400) return;
      const method = /^[A-Z]{1,10}$/.test(req.method ?? "") ? req.method : "?";
      log(`${method} ${routeName} ${res.statusCode} ${Math.round(performance.now() - started)}ms`);
    });

    try {
      const url = req.url ?? "";
      const query = url.indexOf("?");
      const path = query === -1 ? url : url.slice(0, query);
      let route = null;
      /** @type {string[]} */
      let params = [];
      for (const candidate of routes) {
        const match = candidate.pattern.exec(path);
        if (match) {
          route = candidate;
          params = match.slice(1).map((p) => {
            try {
              return decodeURIComponent(p);
            } catch {
              return "";
            }
          });
          break;
        }
      }
      routeName = route?.name ?? routeName;
      quiet = route?.quiet === true;
      // Before anything is looked up or verified, and for an address that leads nowhere too.
      const addressWait = addressLimit(clientAddress(req));
      if (addressWait) return tooMany(req, res, addressWait);
      if (!route) {
        req.resume();
        return sendJson(res, 404, { error: "not_found" });
      }

      const method = req.method === "HEAD" ? "GET" : req.method;
      let user = null;
      if (!route.public) {
        user = await auth.authenticate(req);
        if (!user) {
          req.resume();
          return sendJson(res, 401, { error: "unauthorized" }, { "WWW-Authenticate": "Bearer" });
        }
        const personWait = personLimit(String(user.clerkId ?? user.id));
        if (personWait) return tooMany(req, res, personWait);
      }

      const known = METHODS.find((m) => m === method);
      const handler = known && route[known];
      if (!handler) {
        req.resume();
        return sendJson(res, 405, { error: "method_not_allowed" }, { Allow: methodsOf(route).join(", ") + (route.GET ? ", HEAD" : "") });
      }
      if (crossSiteWrite(req)) {
        req.resume();
        return sendJson(res, 403, { error: "forbidden" });
      }

      // A public route has no user, and its handler asks for none.
      const result = await handler({ req, user: /** @type {import("./data.js").Person} */ (user), params });
      if (method !== "PUT" && method !== "POST") req.resume();
      return sendJson(res, result.status, result.body, result.headers);
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status === 413) res.setHeader("Connection", "close");
        sendJson(res, error.status, { error: error.code, message: error.message });
        if (error.status === 413) res.once("finish", () => req.destroy());
        return;
      }
      if (error instanceof AuthError) {
        log(`sign-in unavailable ${error.code}`);
        return sendJson(res, 503, { error: "unavailable", message: "Sign-in is not available right now." });
      }
      log(`server error ${describeError(error)}`);
      if (!res.headersSent) sendJson(res, 500, { error: "server_error" });
      else res.end();
    }
  };
}
