// The states of an order: every step the table allows is taken, every other one is refused, the states after payment
// follow from the clock, and the payments of an order are rows of their own.
import { afterEach, describe, expect, it } from "vitest";
import { createData } from "./data.js";
import { openDatabase, seedProducts } from "./db.js";
import { AFTER_PAYMENT, canStep, isDerived, movesByItself, stateAt, STATES, STEPS, StepRefused, stepsAt } from "./orderStates.js";
import { products } from "./seed.js";
import { cipher, JANE, orderBody, startApi } from "./test-helpers.js";

/** @typedef {import("./orderStates.js").OrderState} OrderState */

const PAID_AT = new Date("2026-12-29T12:00:00.000Z");
/** The time `minutes` after payment. */
const after = (/** @type {number} */ minutes) => new Date(PAID_AT.getTime() + minutes * 60_000);

describe("the steps of an order with their times", () => {
  const event = (/** @type {OrderState} */ state, /** @type {number} */ minutes) => ({ state, at: after(minutes).toISOString() });

  it("are the recorded ones, and after a payment those the clock has reached", () => {
    const events = [event("awaiting_payment", -2), event("paid", 0)];
    expect(stepsAt(events, after(0.5))).toEqual(events);
    expect(stepsAt(events, after(12))).toEqual([...events, event("preparing", 1), event("in_flight", 10)]);
    expect(stepsAt(events, after(60)).at(-1)).toEqual(event("delivered", 25));
    expect(stepsAt([], after(0))).toEqual([]);
  });

  it("stop following the clock where the order was refunded", () => {
    const events = [event("awaiting_payment", -2), event("paid", 0), event("refunded", 5)];
    expect(stepsAt(events, after(60)).map((step) => step.state)).toEqual(["awaiting_payment", "paid", "preparing", "refunded"]);
  });

  it("end in the state the order is in", () => {
    for (const minutes of [0, 1, 9, 10, 24, 25, 90]) {
      const events = [event("awaiting_payment", -2), event("paid", 0)];
      expect(stepsAt(events, after(minutes)).at(-1)?.state).toBe(stateAt(events[1], after(minutes)));
    }
  });

  it("come by themselves only in the states that wait for a payment or follow the clock", () => {
    expect(STATES.filter(movesByItself)).toEqual(["awaiting_payment", "paid", "preparing", "in_flight"]);
  });
});

/** Every step the table is meant to allow, written out so that a change to the table shows here. */
const ALLOWED = /** @type {[OrderState, OrderState][]} */ ([
  ["awaiting_payment", "paid"],
  ["awaiting_payment", "payment_failed"],
  ["awaiting_payment", "cancelled"],
  ["payment_failed", "awaiting_payment"],
  ["payment_failed", "cancelled"],
  ["paid", "preparing"],
  ["paid", "refunded"],
  ["preparing", "in_flight"],
  ["preparing", "refunded"],
  ["in_flight", "delivered"],
  ["in_flight", "refunded"],
  ["delivered", "refunded"],
  ["refunded", "refund_failed"],
]);

/** How an order that awaits payment gets to each state: the steps to record, and the minutes to let pass. */
const PATHS = /** @type {Record<OrderState, { steps: OrderState[], minutes: number }>} */ ({
  awaiting_payment: { steps: [], minutes: 0 },
  payment_failed: { steps: ["payment_failed"], minutes: 0 },
  cancelled: { steps: ["cancelled"], minutes: 0 },
  paid: { steps: ["paid"], minutes: 0 },
  preparing: { steps: ["paid"], minutes: 1 },
  in_flight: { steps: ["paid"], minutes: 10 },
  delivered: { steps: ["paid"], minutes: 25 },
  refunded: { steps: ["paid", "refunded"], minutes: 0 },
  refund_failed: { steps: ["paid", "refunded", "refund_failed"], minutes: 0 },
});

/** @type {import("node:sqlite").DatabaseSync[]} */
const opened = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

/** One order, awaiting payment, taken to `state`. `now` is the time it is in that state. */
function orderIn(/** @type {OrderState} */ state) {
  const db = openDatabase(":memory:", cipher);
  opened.push(db);
  seedProducts(db, products);
  const data = createData(db, cipher);
  const user = data.users.create({ clerkId: "user_1", email: "jane@example.com", name: "Jane" });
  const { items, delivery, deliveryNote, payment } = orderBody();
  const order = data.createOrder(user.id, {
    lines: items,
    delivery,
    deliveryNote,
    payment: /** @type {import("./validate.js").Payment} */ (payment),
  });
  const { steps, minutes } = PATHS[state];
  for (const step of steps) data.moveOrder(order.id, step, PAID_AT);
  const now = after(minutes);
  const events = () => /** @type {import("./orderStates.js").OrderEvent[]} */ (
    /** @type {unknown} */ (db.prepare("SELECT state, at FROM order_events ORDER BY id").all())
  );
  const payments = () => db.prepare("SELECT provider, method, amount, status, reference FROM payments ORDER BY id").all();
  return { db, data, user, order, now, events, payments, state: () => stateAt(events().at(-1), now) };
}

describe("the table of allowed steps", () => {
  it("has the nine states and allows exactly these steps between them", () => {
    expect([...STATES].sort()).toEqual(
      [
        "awaiting_payment", "cancelled", "delivered", "in_flight", "paid", "payment_failed", "preparing", "refund_failed",
        "refunded",
      ],
    );
    const inTable = STATES.flatMap((from) => STEPS[from].map((to) => [from, to]));
    expect(inTable.sort()).toEqual([...ALLOWED].sort());
  });
});

describe("a step of an order", () => {
  it.each(ALLOWED.filter(([, to]) => !isDerived(to)))("is recorded from %s to %s", (from, to) => {
    const order = orderIn(from);
    expect(order.state()).toBe(from);
    order.data.moveOrder(order.order.id, to, order.now);
    expect(order.events().at(-1)).toEqual({ state: to, at: order.now.toISOString() });
    expect(order.state()).toBe(to);
  });

  it.each(ALLOWED.filter(([, to]) => isDerived(to)))("goes from %s to %s with time alone", (from, to) => {
    const order = orderIn(from);
    const recorded = order.events();
    const minutes = AFTER_PAYMENT.find((later) => later.state === to)?.minutes ?? NaN;
    const last = recorded.at(-1);
    expect(stateAt(last, new Date(after(minutes).getTime() - 1))).toBe(from);
    expect(stateAt(last, after(minutes))).toBe(to);
    // Nothing records it, the step being allowed or not.
    expect(() => order.data.moveOrder(order.order.id, to, order.now)).toThrow(StepRefused);
    expect(order.events()).toEqual(recorded);
  });

  const refused = STATES.flatMap((from) =>
    STATES.filter((to) => !canStep(from, to)).map((to) => /** @type {[OrderState, OrderState]} */ ([from, to])),
  );

  it.each(refused)("is refused from %s to %s and records nothing", (from, to) => {
    const order = orderIn(from);
    const recorded = order.events();
    expect(() => order.data.moveOrder(order.order.id, to, order.now)).toThrow(StepRefused);
    expect(order.events()).toEqual(recorded);
  });

  it("is judged by the state the clock has reached, not by the one last recorded", () => {
    const order = orderIn("paid");
    expect(() => order.data.moveOrder(order.order.id, "cancelled", after(30))).toThrow(
      "an order that is delivered cannot become cancelled",
    );
  });

  it("says the state of an order with nothing recorded is awaiting payment", () => {
    expect(stateAt(undefined, PAID_AT)).toBe("awaiting_payment");
  });
});

describe("a payment", () => {
  const paid = /** @type {const} */ ({ provider: "test", status: "succeeded", reference: "ref-2" });

  it("is a row of its own, for the order's total and by its method, each time one is made", () => {
    const order = orderIn("awaiting_payment");
    order.data.recordPayment(order.order.id, { provider: "test", status: "failed", reference: "ref-1" }, PAID_AT);
    expect(order.state()).toBe("payment_failed");
    order.data.moveOrder(order.order.id, "awaiting_payment", PAID_AT);
    order.data.recordPayment(order.order.id, paid, PAID_AT);
    expect(order.state()).toBe("paid");
    const total = order.order.total;
    expect(order.payments()).toEqual([
      { provider: "test", method: "card", amount: total, status: "failed", reference: "ref-1" },
      { provider: "test", method: "card", amount: total, status: "succeeded", reference: "ref-2" },
    ]);
  });

  it("leaves the order waiting while it is pending", () => {
    const order = orderIn("awaiting_payment");
    order.data.recordPayment(order.order.id, { provider: "test", status: "pending", reference: "ref-1" }, PAID_AT);
    expect(order.state()).toBe("awaiting_payment");
    expect(order.payments()).toHaveLength(1);
  });

  it("is not written when the order cannot take the step it asks for", () => {
    const order = orderIn("cancelled");
    expect(() => order.data.recordPayment(order.order.id, paid, PAID_AT)).toThrow(StepRefused);
    expect(order.payments()).toEqual([]);
    expect(order.state()).toBe("cancelled");
  });
});

describe("an order placed through the API", () => {
  /** @type {import("./test-helpers.js").Api | undefined} */
  let api;
  afterEach(() => api?.close());

  const rows = (/** @type {string} */ query) => api?.db.prepare(query).all();

  it("is paid at once by the simulation when no provider is given, and moves on as time passes", async () => {
    api = await startApi();
    const placed = await api.call("POST", "/api/orders", { as: JANE, body: orderBody() });
    expect(placed).toMatchObject({ status: 201, json: { state: "paid" } });
    expect(rows("SELECT state FROM order_events ORDER BY id")).toEqual([{ state: "awaiting_payment" }, { state: "paid" }]);
    expect(rows("SELECT provider, method, amount, status, reference FROM payments")).toEqual([
      { provider: "simulation", method: "card", amount: placed.json.total, status: "succeeded", reference: null },
    ]);

    // As if it had been paid eleven minutes ago.
    api.db.prepare("UPDATE order_events SET at = ?").run(new Date(Date.now() - 11 * 60_000).toISOString());
    expect((await api.call("GET", `/api/orders/${placed.json.uuid}`, { as: JANE })).json.state).toBe("in_flight");
    expect((await api.call("GET", "/api/orders", { as: JANE })).json[0].state).toBe("in_flight");
  });

  it("asks the provider it is given once, however often the order is sent", async () => {
    /** @type {number[]} */
    const asked = [];
    api = await startApi({
      provider: {
        name: "test",
        start: async (order) => {
          asked.push(order.total);
          return { status: "failed", reference: "ref-9" };
        },
      },
    });
    const send = () =>
      api?.call("POST", "/api/orders", { as: JANE, body: orderBody(), headers: { "Idempotency-Key": "sent-twice-0123456789" } });
    const [first, again] = await Promise.all([send(), send()]);
    expect([first?.status, again?.status].sort()).toEqual([200, 201]);
    expect(asked).toEqual([189]);
    expect((await send())?.json.state).toBe("payment_failed");
    expect(rows("SELECT provider, status, reference FROM payments")).toEqual([
      { provider: "test", status: "failed", reference: "ref-9" },
    ]);
  });

  it("hands over its states and payments in the download, and deletes them with the data", async () => {
    api = await startApi();
    const placed = (await api.call("POST", "/api/orders", { as: JANE, body: orderBody() })).json;
    const [order] = (await api.call("GET", "/api/users/me/export", { as: JANE })).json.orders;
    expect(order.events).toEqual([
      { state: "awaiting_payment", at: placed.createdAt },
      { state: "paid", at: expect.any(String) },
    ]);
    expect(order.payments).toEqual([
      { provider: "simulation", method: "card", amount: placed.total, status: "succeeded", reference: null, createdAt: expect.any(String) },
    ]);

    expect((await api.call("DELETE", "/api/users/me/data", { as: JANE })).status).toBe(200);
    expect(rows("SELECT * FROM order_events")).toEqual([]);
    expect(rows("SELECT * FROM payments")).toEqual([]);
  });
});
