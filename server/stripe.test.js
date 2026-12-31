// Payment on Stripe's page, against a stub of api.stripe.com: the Checkout Session, the signed webhook, what coming back
// from the payment page does not do, the sweep, cancelling and refunding, and that none of it is there without keys.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routes } from "../src/site/routes";
import { API_VERSION, PAGES, stripeSettings } from "./stripe.js";
import { startSweep, STUCK_AFTER_MS, SWEEP_EVERY_MS } from "./sweep.js";
import { JANE, LARS, orderBody, startApi, STRIPE, stripeSignature, stripeStub } from "./test-helpers.js";

/** @typedef {import("./test-helpers.js").Api} Api */
/** @typedef {ReturnType<typeof stripeStub>} Stub */

/** @type {Api[]} */
const running = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const api of running.splice(0)) await api.close();
});

/** The API with payment on a stubbed Stripe, and the ways a test drives it. */
async function shop() {
  const stripe = stripeStub();
  const api = await startApi({ stripe });
  running.push(api);

  const body = (/** @type {Record<string, unknown>} */ overrides = {}) =>
    orderBody({ payment: { method: "stripe" }, lang: "en", ...overrides });
  const place = (/** @type {{ as?: string, key?: string, body?: unknown }} */ { as = JANE, key, body: sent = body() } = {}) =>
    api.call("POST", "/api/orders", { as, body: sent, headers: key ? { "Idempotency-Key": key } : {} });
  /** An order with an open payment page. */
  const placed = async (/** @type {{ as?: string, key?: string }} */ options = {}) => (await place(options)).json;
  const read = async (/** @type {string} */ uuid, as = JANE) => (await api.call("GET", `/api/orders/${uuid}`, { as })).json;
  const cancel = (/** @type {string} */ uuid, as = JANE) => api.call("POST", `/api/orders/${uuid}/cancel`, { as });
  /** "Pay now" on the account page. */
  const payNow = (/** @type {string} */ uuid, { as = JANE, body: sent = /** @type {unknown} */ ({ lang: "en" }) } = {}) =>
    api.call("POST", `/api/orders/${uuid}/pay`, { as, body: sent });

  /** Delivers one event as Stripe does: the JSON, signed. */
  let events = 0;
  const deliver = (
    /** @type {string} */ type,
    /** @type {object} */ object,
    { id = `evt_${++events}`, raw = JSON.stringify({ id, type, data: { object } }, null, 2), signature = stripeSignature(raw) } = {},
  ) => api.call("POST", "/api/stripe/webhook", { raw, headers: { "Content-Type": "application/json", "Stripe-Signature": signature } });
  /** The customer pays on the page, and Stripe says so. */
  const payAndTell = async () => {
    const session = stripe.pay();
    await deliver("checkout.session.completed", session);
    return session;
  };

  const rows = (/** @type {string} */ query) => api.db.prepare(query).all();
  const payments = () => rows("SELECT method, amount, status, reference FROM payments ORDER BY id");
  const states = () => rows("SELECT state FROM order_events ORDER BY id").map((row) => row.state);
  /** Moves every recorded time back, as if it happened `minutes` ago. */
  const age = (/** @type {number} */ minutes) => {
    const then = new Date(Date.now() - minutes * 60_000).toISOString();
    api.db.prepare("UPDATE order_events SET at = ?").run(then);
    api.db.prepare("UPDATE payments SET created_at = ?").run(then);
  };
  const checkout = /** @type {import("./checkout.js").Checkout} */ (api.checkout);
  const sweep = () => checkout.askAboutStuck(new Date(Date.now() - STUCK_AFTER_MS).toISOString());

  return { api, stripe, body, place, placed, read, cancel, payNow, deliver, payAndTell, rows, payments, states, age, sweep };
}

describe("checkout with Stripe's keys", () => {
  it("answers with a Checkout Session that offers card and Swish in SEK, priced by the server", async () => {
    const { api, stripe, place, payments, states } = await shop();
    const answer = await place();
    expect(answer.status).toBe(201);
    expect(answer.json).toMatchObject({
      state: "awaiting_payment",
      total: 189,
      payment: { method: "stripe" },
      checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_1",
    });

    expect(stripe.calls).toHaveLength(1);
    const [call] = stripe.calls;
    expect(call).toMatchObject({ method: "POST", path: "/checkout/sessions", authorization: `Bearer ${STRIPE.secretKey}` });
    expect(call.key).toBe(`checkout-${answer.json.uuid}-0`);
    expect(call.form).toMatchObject({
      mode: "payment",
      "adaptive_pricing[enabled]": "false",
      "allowed_payment_method_types[0]": "card",
      "allowed_payment_method_types[1]": "swish",
      "line_items[0][price_data][currency]": "sek",
      "line_items[0][price_data][unit_amount]": "4500",
      "line_items[0][quantity]": "2",
      "line_items[1][price_data][unit_amount]": "9900",
      "line_items[1][price_data][product_data][name]": "Classic Burger",
      locale: "en",
      client_reference_id: answer.json.uuid,
      success_url: `${STRIPE.siteUrl}/en/confirmation?order=${answer.json.uuid}`,
      cancel_url: `${STRIPE.siteUrl}/en/checkout`,
    });
    expect(call.form["allowed_payment_method_types[2]"]).toBeUndefined();
    // The old name of the list is refused by the API version the calls name.
    expect(call.version).toBe(API_VERSION);
    expect(Object.keys(call.form).some((k) => k.startsWith("payment_method_types"))).toBe(false);
    // Nothing that names the person goes to Stripe from here.
    expect(JSON.stringify(call.form)).not.toMatch(/Jane|Flightpath|0731430121|Ring twice/);

    expect(states()).toEqual(["awaiting_payment"]);
    expect(payments()).toEqual([{ method: "stripe", amount: 189, status: "pending", reference: "cs_test_1" }]);
    expect((await api.call("GET", "/api/health")).json).toEqual({ status: "ok", payments: "stripe" });
  });

  it("sends the customer back in Swedish unless the order says English", async () => {
    const { stripe, place, body } = await shop();
    await place({ body: body({ lang: undefined }) });
    expect(stripe.session().form.cancel_url).toBe(`${STRIPE.siteUrl}/checkout`);
    expect(stripe.session().form.locale).toBe("sv");
  });

  it("returns to addresses the site has", () => {
    for (const lang of /** @type {const} */ (["sv", "en"])) {
      const { confirmation, checkout, profile } = routes[lang];
      expect(PAGES[lang]).toEqual({ confirmation, checkout, profile });
    }
  });

  it("takes no card or Swish detail, and no other method", async () => {
    const { stripe, place, body } = await shop();
    const attempts = [
      { method: "card", cardLast4: "4242" },
      { method: "swish", swishPhone: "0701234567" },
      { method: "stripe", cardLast4: "4242" },
      { method: "stripe", cardNumber: "4242424242424242" },
    ];
    for (const payment of attempts) {
      const answer = await place({ body: body({ payment }) });
      expect(answer.status, JSON.stringify(payment)).toBe(400);
      expect(answer.text).not.toMatch(/4242/);
    }
    expect((await place({ body: body({ lang: "de" }) })).status).toBe(400);
    expect(stripe.calls).toEqual([]);
  });

  it("opens one page for one order, however often it is sent, also at the same moment", async () => {
    const { stripe, place, payments } = await shop();
    stripe.state.delayMs = 30;
    const key = "a".repeat(32);
    const both = await Promise.all([place({ key }), place({ key })]);
    const again = await place({ key });
    const urls = [...both, again].map((answer) => answer.json.checkoutUrl);
    expect(new Set(urls)).toEqual(new Set(["https://checkout.stripe.com/c/pay/cs_test_1"]));
    expect(stripe.sessions.size).toBe(1);
    expect(payments()).toHaveLength(1);
  });

  it("opens a new page when the old one has closed", async () => {
    const { stripe, place, payments, states } = await shop();
    const key = "b".repeat(32);
    const first = await place({ key });
    stripe.session().status = "expired";
    const second = await place({ key });
    expect(second.json.uuid).toBe(first.json.uuid);
    expect(second.json.checkoutUrl).toBe("https://checkout.stripe.com/c/pay/cs_test_2");
    expect(payments().map((p) => p.status)).toEqual(["failed", "pending"]);
    expect(states()).toEqual(["awaiting_payment", "payment_failed", "awaiting_payment"]);
  });

  it("says when Stripe does not answer, and tries anew the next time", async () => {
    const { api, stripe, place, read, payments } = await shop();
    const key = "c".repeat(32);
    stripe.state.down = true;
    const failed = await place({ key });
    expect(failed.status).toBe(502);
    expect(failed.json.error).toBe("payment_unavailable");
    const [{ uuid }] = (await api.call("GET", "/api/orders", { as: JANE })).json;
    expect(await read(uuid)).toMatchObject({ state: "payment_failed" });

    stripe.state.down = false;
    const retried = await place({ key });
    expect(retried.status).toBe(200);
    expect(retried.json).toMatchObject({ uuid, state: "awaiting_payment", checkoutUrl: expect.stringContaining("cs_test_1") });
    expect(stripe.calls.at(-1)?.key).toBe(`checkout-${uuid}-1`);
    expect(payments().map((p) => p.status)).toEqual(["failed", "pending"]);
  });
});

describe("the webhook", () => {
  it("marks the order paid, from a signature over the bytes as they arrived", async () => {
    const { stripe, placed, read, deliver, payments, states } = await shop();
    const order = await placed();
    const session = stripe.pay();
    // Spacing that no serialiser would produce again: only the raw bytes carry this signature.
    const raw = `{ "id":"evt_raw",   "type":"checkout.session.completed",\n\n"data":{"object":${JSON.stringify(session)}}}  `;
    const answer = await deliver("", {}, { raw });
    expect(answer).toMatchObject({ status: 200, json: { received: true } });
    expect((await read(order.uuid)).state).toBe("paid");
    expect(payments()).toEqual([{ method: "stripe", amount: 189, status: "succeeded", reference: "cs_test_1" }]);
    expect(states()).toEqual(["awaiting_payment", "paid"]);
  });

  it("refuses what is not signed with the secret over exactly these bytes, and notes nothing", async () => {
    const { stripe, placed, read, deliver, rows } = await shop();
    const order = await placed();
    const raw = JSON.stringify({ id: "evt_forged", type: "checkout.session.completed", data: { object: stripe.pay() } });
    const now = Math.floor(Date.now() / 1000);
    const attempts = {
      "no signature": "",
      "another secret": stripeSignature(raw, { secret: "whsec_other" }),
      "other bytes": stripeSignature(JSON.stringify(JSON.parse(raw), null, 1)),
      "an old signature": stripeSignature(raw, { time: now - 301 }),
      "a signature from the future": stripeSignature(raw, { time: now + 600 }),
      "no time": stripeSignature(raw).replace(/^t=\d+,/, ""),
      "not hex": `t=${now},v1=zz`,
    };
    for (const [name, signature] of Object.entries(attempts)) {
      const answer = await deliver("", {}, { raw, signature });
      expect(answer.status, name).toBe(400);
      expect(answer.json.error, name).toBe("invalid_signature");
    }
    expect((await read(order.uuid)).state).toBe("awaiting_payment");
    expect(rows("SELECT * FROM webhook_events")).toEqual([]);
    // Stripe signs with every secret while one is being changed; one that matches is enough.
    const rolling = `${stripeSignature(raw, { secret: "whsec_other" })},${stripeSignature(raw).split(",")[1]}`;
    expect((await deliver("", {}, { raw, signature: rolling })).status).toBe(200);
    expect((await read(order.uuid)).state).toBe("paid");
  });

  it("takes each event id once", async () => {
    const { stripe, placed, deliver, payments, states, rows } = await shop();
    await placed();
    const session = stripe.pay();
    for (let i = 0; i < 3; i++) {
      expect((await deliver("checkout.session.completed", session, { id: "evt_same" })).status).toBe(200);
    }
    expect(rows("SELECT id, type FROM webhook_events")).toEqual([{ id: "evt_same", type: "checkout.session.completed" }]);
    expect(states()).toEqual(["awaiting_payment", "paid"]);
    // A second event about the same payment changes nothing either.
    await deliver("checkout.session.async_payment_succeeded", session);
    await deliver("checkout.session.expired", session);
    expect(payments().map((p) => p.status)).toEqual(["succeeded"]);
    expect(states()).toEqual(["awaiting_payment", "paid"]);
  });

  it("does not note an event whose handling failed, so Stripe's next try counts", async () => {
    const { api, stripe, placed, deliver, rows, read } = await shop();
    const order = await placed();
    const session = stripe.pay();
    api.db.exec("CREATE TRIGGER full BEFORE INSERT ON order_events BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    expect((await deliver("checkout.session.completed", session, { id: "evt_retry" })).status).toBe(500);
    expect(rows("SELECT * FROM webhook_events")).toEqual([]);
    api.db.exec("DROP TRIGGER full");
    expect((await deliver("checkout.session.completed", session, { id: "evt_retry" })).status).toBe(200);
    expect((await read(order.uuid)).state).toBe("paid");
  });

  it("waits for a Swish payment that is still on its way, then follows what becomes of it", async () => {
    const { stripe, place, read, deliver } = await shop();
    const good = (await place()).json;
    const first = stripe.process();
    await deliver("checkout.session.completed", first);
    expect((await read(good.uuid)).state).toBe("awaiting_payment");
    await deliver("checkout.session.async_payment_succeeded", stripe.pay(first.id));
    expect((await read(good.uuid)).state).toBe("paid");

    const bad = (await place()).json;
    await deliver("checkout.session.async_payment_failed", stripe.decline());
    expect((await read(bad.uuid)).state).toBe("payment_failed");
  });

  it("closes an order whose page ran out", async () => {
    const { stripe, placed, read, deliver } = await shop();
    const order = await placed();
    await deliver("checkout.session.expired", { ...stripe.session(), status: "expired" });
    expect((await read(order.uuid)).state).toBe("payment_failed");
  });

  it("does not count money that is not the order's", async () => {
    const { api, stripe, placed, read, deliver } = await shop();
    const order = await placed();
    const session = stripe.pay();
    await deliver("checkout.session.completed", { ...session, amount_total: 100 });
    await deliver("checkout.session.completed", { ...session, currency: "eur" });
    expect((await read(order.uuid)).state).toBe("awaiting_payment");
    expect(api.paymentLines).toHaveLength(2);
  });

  it("answers 200 to what it has no use for", async () => {
    const { deliver, rows } = await shop();
    expect((await deliver("customer.created", { id: "cus_1" })).status).toBe(200);
    expect((await deliver("checkout.session.completed", { id: "cs_unknown", payment_status: "paid" })).status).toBe(200);
    expect(rows("SELECT * FROM webhook_events")).toHaveLength(2);
  });
});

describe("the key of a paid order", () => {
  const key = "f".repeat(32);

  it.each(["the webhook", "the sweep"])("is free once %s has said it is paid: the same basket is a new order", async (by) => {
    const { stripe, place, read, payAndTell, age, sweep, states } = await shop();
    const first = (await place({ key })).json;
    if (by === "the webhook") await payAndTell();
    else {
      stripe.pay();
      age(11);
      await sweep();
    }
    const next = await place({ key });
    expect(next.status).toBe(201);
    expect(next.json.uuid).not.toBe(first.uuid);
    expect(next.json).toMatchObject({ state: "awaiting_payment", checkoutUrl: expect.stringContaining("cs_test_2") });
    expect((await read(first.uuid)).state).toBe("paid");
    expect(states()).toEqual(["awaiting_payment", "paid", "awaiting_payment"]);
    // And that one is sent once, as any order is.
    expect((await place({ key })).json.uuid).toBe(next.json.uuid);
  });

  it("is kept while the payment has failed, so trying again pays the same order", async () => {
    const { stripe, place, deliver } = await shop();
    const first = (await place({ key })).json;
    await deliver("checkout.session.async_payment_failed", stripe.decline());
    const again = await place({ key });
    expect(again).toMatchObject({ status: 200, json: { uuid: first.uuid, checkoutUrl: expect.stringContaining("cs_test_2") } });
  });
});

describe("coming back from the payment page", () => {
  it("changes nothing: reading the order asks Stripe nothing and says what the webhook has said", async () => {
    const { stripe, placed, read } = await shop();
    const order = await placed();
    stripe.pay();
    const calls = stripe.calls.length;
    expect((await read(order.uuid)).state).toBe("awaiting_payment");
    expect(stripe.calls).toHaveLength(calls);
  });

  it("opens no second page for a paid order the webhook has not told of yet", async () => {
    const { stripe, place } = await shop();
    const key = "d".repeat(32);
    await place({ key });
    stripe.pay();
    const again = await place({ key });
    expect(again.json).toMatchObject({ state: "awaiting_payment", checkoutUrl: null });
    expect(stripe.sessions.size).toBe(1);
  });
});

describe("paying for an order that is already placed", () => {
  /** @param {Awaited<ReturnType<typeof shop>>} s */
  const orders = (s) => s.rows("SELECT id FROM orders").length;
  /** The pages that somebody could pay on. */
  const openPages = (/** @type {Stub} */ stripe) => [...stripe.sessions.values()].filter((page) => page.status === "open");

  it("hands out the order's one open page for a second click, a second tab and the checkout, also at the same moment", async () => {
    const s = await shop();
    s.stripe.state.delayMs = 30;
    const key = "1".repeat(32);
    const order = (await s.place({ key })).json;
    const answers = await Promise.all([s.payNow(order.uuid), s.payNow(order.uuid), s.place({ key }), s.payNow(order.id)]);
    for (const answer of [...answers, await s.payNow(order.uuid)]) {
      expect(answer).toMatchObject({ status: 200, json: { uuid: order.uuid, state: "awaiting_payment", checkoutUrl: order.checkoutUrl } });
    }
    expect(orders(s)).toBe(1);
    expect(s.stripe.sessions.size).toBe(1);
    expect(s.payments()).toHaveLength(1);
  });

  it("opens one new page after a failed payment, however many ask at once, and it leads back to the account page", async () => {
    const s = await shop();
    const order = await s.placed();
    await s.deliver("checkout.session.async_payment_failed", s.stripe.decline());
    expect(await s.read(order.uuid)).toMatchObject({ state: "payment_failed", expired: false });

    s.stripe.state.delayMs = 30;
    const answers = await Promise.all([s.payNow(order.uuid), s.payNow(order.uuid), s.payNow(order.uuid)]);
    expect(new Set(answers.map((answer) => answer.json.checkoutUrl))).toEqual(new Set(["https://checkout.stripe.com/c/pay/cs_test_2"]));
    expect(openPages(s.stripe)).toHaveLength(1);
    expect(s.payments().map((p) => p.status)).toEqual(["failed", "pending"]);
    expect(orders(s)).toBe(1);
    const { form } = s.stripe.session();
    expect(form).toMatchObject({
      client_reference_id: order.uuid,
      locale: "en",
      cancel_url: `${STRIPE.siteUrl}/en/profile`,
      success_url: `${STRIPE.siteUrl}/en/confirmation?order=${order.uuid}`,
    });

    await s.payAndTell();
    expect((await s.read(order.uuid)).state).toBe("paid");
    expect(s.payments().map((p) => p.status)).toEqual(["failed", "succeeded"]);
    expect(s.states()).toEqual(["awaiting_payment", "payment_failed", "awaiting_payment", "paid"]);
  });

  it("opens nothing for an order that is paid, also before the webhook has told of it", async () => {
    const s = await shop();
    const order = await s.placed();
    const session = s.stripe.pay();
    expect(await s.payNow(order.uuid)).toMatchObject({ status: 200, json: { state: "awaiting_payment", checkoutUrl: null } });
    await s.deliver("checkout.session.completed", session);
    expect(await s.payNow(order.uuid)).toMatchObject({ status: 200, json: { state: "paid", checkoutUrl: null } });
    expect(s.stripe.sessions.size).toBe(1);
    expect(s.payments().map((p) => p.status)).toEqual(["succeeded"]);
  });

  it("opens nothing while Stripe is still at work on a payment", async () => {
    const s = await shop();
    const order = await s.placed();
    s.stripe.process();
    expect(await s.payNow(order.uuid)).toMatchObject({ status: 200, json: { state: "awaiting_payment", checkoutUrl: null } });
    expect(s.stripe.sessions.size).toBe(1);
  });

  it("can be tried again when Stripe did not answer, for the same order and with one page to pay on", async () => {
    const s = await shop();
    const order = await s.placed();
    await s.deliver("checkout.session.async_payment_failed", s.stripe.decline());
    s.stripe.state.down = true;
    expect(await s.payNow(order.uuid)).toMatchObject({ status: 502, json: { error: "payment_unavailable" } });
    s.stripe.state.down = false;
    const again = await s.payNow(order.uuid);
    expect(again).toMatchObject({ status: 200, json: { uuid: order.uuid, checkoutUrl: expect.stringContaining("cs_test_2") } });
    expect(orders(s)).toBe(1);
    expect(openPages(s.stripe)).toHaveLength(1);
  });

  it("says that the time has run out, once Stripe has closed the page or said so, and opens no new one", async () => {
    const s = await shop();
    const key = "2".repeat(32);
    const order = (await s.place({ key })).json;
    // The page closed an hour ago and the message about it was lost.
    s.age(61);
    s.stripe.session().status = "expired";
    expect(await s.read(order.uuid)).toMatchObject({ state: "awaiting_payment", expired: false });
    for (let i = 0; i < 2; i++) {
      expect(await s.payNow(order.uuid)).toMatchObject({ status: 409, json: { error: "payment_expired" } });
    }
    expect(await s.read(order.uuid)).toMatchObject({ state: "payment_failed", expired: true });
    expect((await s.api.call("GET", "/api/orders", { as: JANE })).json[0]).toMatchObject({ uuid: order.uuid, expired: true });
    expect(s.stripe.sessions.size).toBe(1);

    // The checkout, which still holds the basket, opens the same order again.
    const again = await s.place({ key });
    expect(again.json).toMatchObject({ uuid: order.uuid, state: "awaiting_payment", expired: false, checkoutUrl: expect.any(String) });
    expect(orders(s)).toBe(1);
    expect(openPages(s.stripe)).toHaveLength(1);
  });

  it("does not call an order expired while its payment can still come through", async () => {
    const s = await shop();
    const order = await s.placed();
    s.age(120);
    expect(await s.read(order.uuid)).toMatchObject({ state: "awaiting_payment", expired: false });
    await s.payAndTell();
    expect(await s.read(order.uuid)).toMatchObject({ state: "paid", expired: false });
  });

  it("leaves a cancelled order cancelled, whatever comes late and whoever pays at the same moment", async () => {
    const s = await shop();
    const order = await s.placed();
    const page = s.stripe.session();
    s.stripe.state.delayMs = 30;
    const [, paid] = await Promise.all([s.cancel(order.uuid), s.payNow(order.uuid)]);
    expect(paid).toMatchObject({ status: 200, json: { state: "cancelled", checkoutUrl: null } });
    await s.deliver("checkout.session.expired", page);
    await s.deliver("checkout.session.async_payment_failed", page);
    s.age(11);
    await s.sweep();
    expect(await s.payNow(order.uuid)).toMatchObject({ status: 200, json: { state: "cancelled", checkoutUrl: null } });
    expect((await s.read(order.uuid)).state).toBe("cancelled");
    expect(openPages(s.stripe)).toEqual([]);
    expect(s.states()).toEqual(["awaiting_payment", "payment_failed", "cancelled"]);

    // The other way round: a page opened just before the cancellation is closed by it.
    const second = await s.placed();
    s.stripe.decline();
    await s.deliver("checkout.session.async_payment_failed", s.stripe.session());
    await Promise.all([s.payNow(second.uuid), s.cancel(second.uuid)]);
    expect((await s.read(second.uuid)).state).toBe("cancelled");
    expect(openPages(s.stripe)).toEqual([]);
  });

  it("is for the person's own orders, takes a language and nothing else, and is not there without Stripe", async () => {
    const s = await shop();
    const order = await s.placed();
    expect((await s.payNow(order.uuid, { as: LARS })).status).toBe(404);
    expect((await s.api.call("POST", `/api/orders/${order.uuid}/pay`, { body: {} })).status).toBe(401);
    for (const body of [{ lang: "de" }, { lang: "en", amount: 1 }, []]) {
      expect((await s.payNow(order.uuid, { body })).status, JSON.stringify(body)).toBe(400);
    }
    expect((await s.payNow(order.uuid, { body: {} })).status).toBe(200);
    expect(s.stripe.sessions.size).toBe(1);

    const plain = await startApi();
    running.push(plain);
    const simulated = (await plain.call("POST", "/api/orders", { as: JANE, body: orderBody() })).json;
    expect((await plain.call("POST", `/api/orders/${simulated.uuid}/pay`, { as: JANE, body: {} })).status).toBe(404);
  });
});

describe("the steps of an order", () => {
  it("come with their times, and a late message from Stripe adds the payment at the time it is told", async () => {
    const s = await shop();
    const order = await s.placed();
    expect(order.steps).toEqual([{ state: "awaiting_payment", at: order.createdAt }]);
    await s.deliver("checkout.session.expired", { ...s.stripe.session(), status: "expired" });
    // The word that it was paid comes after the word that it was not: the money counts.
    await s.payAndTell();
    const read = await s.read(order.uuid);
    expect(read.state).toBe("paid");
    expect(read.steps.map((/** @type {{ state: string }} */ step) => step.state)).toEqual([
      "awaiting_payment",
      "payment_failed",
      "awaiting_payment",
      "paid",
    ]);
    const [listed] = (await s.api.call("GET", "/api/orders", { as: JANE })).json;
    expect(listed.steps).toEqual(read.steps);
  });
});

describe("the sweep", () => {
  it("asks about payments that have been silent for ten minutes, and writes what Stripe answers", async () => {
    const { stripe, place, read, age, sweep } = await shop();
    const orders = [];
    for (let i = 0; i < 5; i++) orders.push((await place()).json);
    const [paid, expired, declined, processing, open] = [...stripe.sessions.keys()];
    stripe.pay(paid);
    stripe.session(expired).status = "expired";
    stripe.decline(declined);
    stripe.process(processing);
    const calls = stripe.calls.length;

    expect(await sweep()).toBe(0);
    expect(stripe.calls).toHaveLength(calls);

    age(11);
    expect(await sweep()).toBe(5);
    const states = await Promise.all(orders.map(async (order) => (await read(order.uuid)).state));
    expect(states).toEqual(["paid", "payment_failed", "payment_failed", "awaiting_payment", "awaiting_payment"]);
    expect(stripe.session(open).status).toBe("open");
    // Only the two that are still open are asked about again.
    expect(await sweep()).toBe(2);
  });

  it("goes on to the next payment when one question fails", async () => {
    const { api, stripe, place, read, age, sweep } = await shop();
    const first = (await place()).json;
    const second = (await place()).json;
    stripe.pay("cs_test_2");
    stripe.sessions.delete("cs_test_1");
    age(11);
    await sweep();
    expect((await read(first.uuid)).state).toBe("awaiting_payment");
    expect((await read(second.uuid)).state).toBe("paid");
    expect(api.paymentLines).toEqual([expect.stringContaining("resource_missing")]);
  });

  it("runs at start and every ten minutes until it is stopped", async () => {
    vi.useFakeTimers();
    /** @type {string[]} */
    const cutoffs = [];
    const askAboutStuck = async (/** @type {string} */ cutoff) => {
      cutoffs.push(cutoff);
      return 0;
    };
    const stop = startSweep({ checkout: { askAboutStuck }, log: () => {} });
    expect(cutoffs).toEqual([new Date(Date.now() - STUCK_AFTER_MS).toISOString()]);
    await vi.advanceTimersByTimeAsync(SWEEP_EVERY_MS);
    expect(cutoffs).toHaveLength(2);
    stop();
    await vi.advanceTimersByTimeAsync(SWEEP_EVERY_MS);
    expect(cutoffs).toHaveLength(2);
  });
});

describe("cancelling", () => {
  it("closes the payment page of an unpaid order, so that nothing can be paid on it", async () => {
    const { stripe, place, cancel, payments, states } = await shop();
    const key = "e".repeat(32);
    const order = (await place({ key })).json;
    const answer = await cancel(order.uuid);
    expect(answer).toMatchObject({ status: 200, json: { state: "cancelled" } });
    expect(stripe.session().status).toBe("expired");
    expect(stripe.refundCalls()).toEqual([]);
    expect(payments().map((p) => p.status)).toEqual(["failed"]);
    expect(states()).toEqual(["awaiting_payment", "payment_failed", "cancelled"]);
    // The same cart sent again is a new order.
    const next = await place({ key });
    expect(next.status).toBe(201);
    expect(next.json.uuid).not.toBe(order.uuid);
  });

  it("refunds a paid order, once however often it is asked, also at the same moment", async () => {
    const { stripe, placed, cancel, payAndTell, payments, states } = await shop();
    const order = await placed();
    await payAndTell();
    const both = await Promise.all([cancel(order.uuid), cancel(order.uuid)]);
    for (const answer of [...both, await cancel(order.uuid)]) {
      expect(answer).toMatchObject({ status: 200, json: { state: "refunded" } });
    }
    expect(stripe.refundCalls()).toHaveLength(1);
    expect(stripe.refundCalls()[0].form).toEqual({ payment_intent: "pi_test_1", "metadata[order_uuid]": order.uuid });
    expect(payments()).toEqual([
      { method: "stripe", amount: 189, status: "succeeded", reference: "cs_test_1" },
      { method: "stripe", amount: 189, status: "refunded", reference: "re_test_1" },
    ]);
    expect(states()).toEqual(["awaiting_payment", "paid", "refunded"]);
  });

  it("refunds an order that was paid before the webhook said so", async () => {
    const { stripe, placed, cancel, states } = await shop();
    const order = await placed();
    stripe.pay();
    expect((await cancel(order.uuid)).json.state).toBe("refunded");
    expect(stripe.refundCalls()).toHaveLength(1);
    expect(states()).toEqual(["awaiting_payment", "paid", "refunded"]);
  });

  it("waits while a payment is being processed", async () => {
    const { stripe, placed, cancel, read } = await shop();
    const order = await placed();
    stripe.process();
    const answer = await cancel(order.uuid);
    expect(answer).toMatchObject({ status: 409, json: { error: "payment_processing" } });
    expect((await read(order.uuid)).state).toBe("awaiting_payment");
  });

  it("is possible until the drone takes off", async () => {
    const { stripe, placed, cancel, payAndTell, age } = await shop();
    const preparing = await placed();
    await payAndTell();
    age(9);
    expect((await cancel(preparing.uuid)).json.state).toBe("refunded");

    const flying = await placed();
    await payAndTell();
    age(11);
    const answer = await cancel(flying.uuid);
    expect(answer).toMatchObject({ status: 409, json: { error: "too_late" } });
    expect(stripe.refundCalls()).toHaveLength(1);
  });

  it("leaves the order paid when the refund does not go through, and can be tried again", async () => {
    const { stripe, placed, cancel, read, payAndTell, payments } = await shop();
    const order = await placed();
    await payAndTell();

    stripe.state.down = true;
    expect((await cancel(order.uuid)).status).toBe(502);
    stripe.state.down = false;
    stripe.state.refundError = "balance_insufficient";
    expect((await cancel(order.uuid)).status).toBe(502);
    stripe.state.refundError = "";
    stripe.state.refundStatus = "failed";
    expect((await cancel(order.uuid)).status).toBe(502);
    expect((await read(order.uuid)).state).toBe("paid");

    stripe.state.refundStatus = "pending";
    expect((await cancel(order.uuid)).json.state).toBe("refunded");
    expect(stripe.refundCalls().at(-1)?.key).toBe(`refund-${order.uuid}-1`);
    expect(payments().map((p) => p.status)).toEqual(["succeeded", "failed", "refunded"]);
  });

  it("takes a refund already made at Stripe as done", async () => {
    const { stripe, placed, cancel, payAndTell } = await shop();
    const order = await placed();
    await payAndTell();
    stripe.state.refundError = "charge_already_refunded";
    expect((await cancel(order.uuid)).json.state).toBe("refunded");
  });

  it("notes a refund that fails later, once", async () => {
    const { api, stripe, placed, cancel, payAndTell, deliver, payments } = await shop();
    const order = await placed();
    await payAndTell();
    stripe.state.refundStatus = "pending";
    await cancel(order.uuid);
    await deliver("refund.updated", { id: "re_test_1", status: "succeeded" });
    await deliver("refund.failed", { id: "re_test_1", status: "failed" });
    await deliver("refund.updated", { id: "re_test_1", status: "failed" });
    expect(payments().map((p) => p.status)).toEqual(["succeeded", "refunded", "failed"]);
    expect(api.paymentLines).toEqual([expect.stringContaining("by hand")]);
  });

  it.each(["failed", "canceled"])("no longer calls an order refunded when its refund is %s later", async (status) => {
    const { api, stripe, placed, cancel, read, payAndTell, deliver, states } = await shop();
    const order = await placed();
    await payAndTell();
    stripe.state.refundStatus = "pending";
    expect((await cancel(order.uuid)).json.state).toBe("refunded");

    await deliver("refund.updated", { id: "re_test_1", status });
    expect((await read(order.uuid)).state).toBe("refund_failed");
    expect(states()).toEqual(["awaiting_payment", "paid", "refunded", "refund_failed"]);
    const [exported] = (await api.call("GET", "/api/users/me/export", { as: JANE })).json.orders;
    expect(exported.events.at(-1).state).toBe("refund_failed");
    expect(exported.payments.at(-1)).toMatchObject({ status: "failed", reference: "re_test_1" });
    // It is made by hand from here: cancelling again sends nothing to Stripe.
    expect(await cancel(order.uuid)).toMatchObject({ status: 200, json: { state: "refund_failed" } });
    expect(stripe.refundCalls()).toHaveLength(1);
  });

  /** A paid order, and the event Stripe sends about a refund of it that failed, with what createRefund put on it. */
  async function paidOrder() {
    const at = await shop();
    const order = await at.placed();
    await at.payAndTell();
    const tell = (/** @type {string} */ id, type = "refund.failed") =>
      at.deliver(type, { id, status: "failed", metadata: { order_uuid: order.uuid } });
    return { ...at, order, tell };
  }

  it("keeps a failure that arrives before the refund's row is stored, and leaves the order paid", async () => {
    const { api, stripe, order, tell, cancel, read, payments, states } = await paidOrder();
    stripe.state.refundStatus = "pending";
    stripe.state.onRefund = async (refund) => {
      expect((await tell(refund.id)).status).toBe(200);
      await tell(refund.id, "refund.updated");
    };
    expect(await cancel(order.uuid)).toMatchObject({ status: 502, json: { error: "payment_unavailable" } });
    expect((await read(order.uuid)).state).toBe("paid");
    expect(states()).toEqual(["awaiting_payment", "paid"]);
    expect(payments().map((p) => [p.status, p.reference])).toEqual([
      ["succeeded", "cs_test_1"],
      ["failed", "re_test_1"],
    ]);
    expect(api.paymentLines[0]).toContain("stays as it was");

    // The next try is a new refund.
    stripe.state.onRefund = null;
    expect((await cancel(order.uuid)).json.state).toBe("refunded");
    expect(stripe.refundCalls().at(-1)?.key).toBe(`refund-${order.uuid}-1`);
    expect(payments().map((p) => p.status)).toEqual(["succeeded", "failed", "refunded"]);
  });

  it("writes one row for a refund turned down at once that the webhook told of first", async () => {
    const { stripe, order, tell, cancel, payments } = await paidOrder();
    stripe.state.refundStatus = "failed";
    stripe.state.onRefund = (refund) => tell(refund.id);
    expect((await cancel(order.uuid)).status).toBe(502);
    expect(payments().map((p) => p.status)).toEqual(["succeeded", "failed"]);
  });

  it("keeps the failure of a refund whose answer was lost", async () => {
    const { stripe, order, tell, cancel, read, payments } = await paidOrder();
    stripe.state.onRefund = () => {
      throw new TypeError("connection reset");
    };
    expect((await cancel(order.uuid)).status).toBe(502);
    await tell("re_test_1");
    expect((await read(order.uuid)).state).toBe("paid");
    expect(payments().map((p) => [p.status, p.reference])).toEqual([
      ["succeeded", "cs_test_1"],
      ["failed", "re_test_1"],
    ]);
  });

  it("takes back \"refunded\" from an order whose refund was found already made, when that one fails", async () => {
    const { stripe, order, tell, cancel, read } = await paidOrder();
    stripe.state.refundError = "charge_already_refunded";
    await cancel(order.uuid);
    await tell("re_from_before");
    expect((await read(order.uuid)).state).toBe("refund_failed");
  });

  it("leaves an order refunded when an earlier, other refund of it is told of late", async () => {
    const { stripe, order, tell, cancel, read, payments } = await paidOrder();
    await cancel(order.uuid);
    await tell("re_earlier");
    expect((await read(order.uuid)).state).toBe("refunded");
    expect(payments().at(-1)).toMatchObject({ status: "failed", reference: "re_earlier" });
    expect(stripe.refundCalls()).toHaveLength(1);
  });

  it("has nothing to write for a failed refund of no order of this site", async () => {
    const { api, deliver, payments } = await paidOrder();
    const stranger = { id: "re_other", status: "failed", metadata: { order_uuid: "not-an-order" } };
    expect((await deliver("refund.failed", stranger)).status).toBe(200);
    expect((await deliver("refund.failed", { id: "re_bare", status: "failed" })).status).toBe(200);
    expect(payments()).toHaveLength(1);
    expect(api.paymentLines).toEqual([]);
  });

  it("is only for the person's own order", async () => {
    const { api, stripe, placed, cancel } = await shop();
    const order = await placed();
    const calls = stripe.calls.length;
    expect((await cancel(order.uuid, LARS)).status).toBe(404);
    expect((await api.call("POST", `/api/orders/${order.uuid}/cancel`)).status).toBe(401);
    const forged = await api.call("POST", `/api/orders/${order.uuid}/cancel`, {
      headers: { Cookie: `demo_user=${encodeURIComponent(JANE)}`, "Sec-Fetch-Site": "cross-site" },
    });
    expect(forged.status).toBe(403);
    expect(stripe.calls).toHaveLength(calls);
  });

  it("does not reach an order the simulation took", async () => {
    const { api, cancel } = await shop();
    const user = (await api.call("PUT", "/api/users/me", { as: JANE, body: {} })).json;
    const { items, delivery, deliveryNote } = orderBody();
    const order = api.data.createOrder(user.id, { lines: items, delivery, deliveryNote, payment: { method: "card", cardLast4: "4242" } });
    api.data.recordPayment(order.id, { provider: "simulation", status: "succeeded", reference: null });
    expect(await cancel(order.uuid)).toMatchObject({ status: 409, json: { error: "not_cancellable" } });
  });
});

describe("deleting a person's data", () => {
  it("closes their open payment pages first, and goes on when Stripe does not answer", async () => {
    const { api, stripe, placed, rows } = await shop();
    await placed();
    expect((await api.call("DELETE", "/api/users/me/data", { as: JANE })).status).toBe(200);
    expect(stripe.session().status).toBe("expired");

    await placed();
    stripe.state.down = true;
    expect((await api.call("DELETE", "/api/users/me/data", { as: JANE })).status).toBe(200);
    expect(rows("SELECT * FROM orders")).toEqual([]);
  });
});

describe("without Stripe's keys", () => {
  it("has no webhook and no cancelling, and pays by the simulation as before", async () => {
    const api = await startApi();
    running.push(api);
    expect((await api.call("GET", "/api/health")).json).toEqual({ status: "ok" });
    expect((await api.call("POST", "/api/stripe/webhook", { raw: "{}" })).status).toBe(404);
    const placed = await api.call("POST", "/api/orders", { as: JANE, body: orderBody() });
    expect(placed.json).toMatchObject({ state: "paid", payment: { method: "card", cardLast4: "4242" } });
    expect(placed.json).not.toHaveProperty("checkoutUrl");
    expect((await api.call("POST", `/api/orders/${placed.json.uuid}/cancel`, { as: JANE })).status).toBe(404);
    for (const overrides of [{ payment: { method: "stripe" } }, { lang: "de" }]) {
      expect((await api.call("POST", "/api/orders", { as: JANE, body: orderBody(overrides) })).status).toBe(400);
    }
  });
});

describe("the settings", () => {
  const keys = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x" };

  it("are absent with neither key, and take the site's address from the allowed origins or SITE_URL", () => {
    expect(stripeSettings({}, ["https://a.example"])).toBeNull();
    expect(stripeSettings({ STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: " " }, [])).toBeNull();
    expect(stripeSettings(keys, ["https://a.example"])).toEqual({ secretKey: "sk_test_x", webhookSecret: "whsec_x", siteUrl: "https://a.example" });
    expect(stripeSettings({ ...keys, SITE_URL: "http://localhost:5173/" }, ["https://a.example"])?.siteUrl).toBe("http://localhost:5173");
  });

  it("refuse half a setup, a key that takes real money and a missing address", () => {
    expect(() => stripeSettings({ STRIPE_SECRET_KEY: "sk_test_x" }, ["https://a.example"])).toThrow("STRIPE_WEBHOOK_SECRET");
    expect(() => stripeSettings({ STRIPE_WEBHOOK_SECRET: "whsec_x" }, ["https://a.example"])).toThrow("STRIPE_SECRET_KEY");
    expect(() => stripeSettings({ ...keys, STRIPE_SECRET_KEY: "sk_live_x" }, ["https://a.example"])).toThrow("test key");
    expect(() => stripeSettings(keys, [])).toThrow("SITE_URL");
    expect(() => stripeSettings({ ...keys, SITE_URL: "shop.example" }, [])).toThrow("SITE_URL");
  });

  it("stop the process at start when they do not hold, and turn Stripe on when they do", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dd-stripe-"));
    const start = (/** @type {Record<string, string>} */ env) =>
      spawn(process.execPath, [fileURLToPath(new URL("./index.js", import.meta.url))], {
        env: { PATH: process.env.PATH, DATA_DIR: dir, HOST: "127.0.0.1", PORT: "0", AUTH_MODE: "demo", ...env },
        stdio: ["ignore", "pipe", "pipe"],
      });
    /** What the process printed up to `line`, or up to its end. */
    const until = (/** @type {ReturnType<typeof start>} */ child, /** @type {string} */ line) =>
      new Promise((resolve) => {
        let output = "";
        for (const stream of [child.stdout, child.stderr]) {
          stream.on("data", (chunk) => {
            output += chunk;
            if (output.includes(line)) resolve(output);
          });
        }
        child.on("close", () => resolve(output));
      });
    try {
      const half = start({ STRIPE_SECRET_KEY: "sk_test_x" });
      expect(await until(half, "API on ")).toContain("STRIPE_WEBHOOK_SECRET is not");
      expect(half.exitCode).toBe(1);

      const whole = start({ ...keys, SITE_URL: "http://localhost:5173" });
      const output = await until(whole, "API on ");
      whole.kill();
      expect(output).toContain("payments: Stripe, test mode");
      expect(output).not.toContain("sk_test_x");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
