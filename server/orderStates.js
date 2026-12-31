// The states an order can be in and the steps allowed between them. An order is cancelled only before it is paid; a
// paid order that is taken back is refunded. A refund that turns out not to have gone through makes it refund_failed.
//
// Payment is the last thing that is recorded as happening to a flight: preparing, in_flight and delivered follow from
// the time since the order was paid, so nothing has to run to move an order on.

export const STEPS = /** @type {const} */ ({
  awaiting_payment: ["paid", "payment_failed", "cancelled"],
  payment_failed: ["awaiting_payment", "cancelled"],
  paid: ["preparing", "refunded"],
  preparing: ["in_flight", "refunded"],
  in_flight: ["delivered", "refunded"],
  delivered: ["refunded"],
  cancelled: [],
  refunded: ["refund_failed"],
  refund_failed: [],
});

/** @typedef {keyof typeof STEPS} OrderState */
/** @typedef {{ state: OrderState, at: string }} OrderEvent  a state that was recorded, and when */

export const STATES = /** @type {OrderState[]} */ (Object.keys(STEPS));

/** The states a paid order reaches by itself, each with the minutes after payment at which it does, in order. */
export const AFTER_PAYMENT = /** @type {const} */ ([
  { state: "preparing", minutes: 1 },
  { state: "in_flight", minutes: 10 },
  { state: "delivered", minutes: 25 },
]);

/** True while an order can change with nobody pressing anything: a payment is awaited or the flight goes on. */
export const movesByItself = (/** @type {OrderState} */ state) =>
  state === "awaiting_payment" || state === "paid" || state === "preparing" || state === "in_flight";

/** True for a state that follows from the clock and is therefore never recorded. */
export const isDerived = (/** @type {OrderState} */ state) => AFTER_PAYMENT.some((later) => later.state === state);

export const canStep = (/** @type {OrderState} */ from, /** @type {OrderState} */ to) =>
  /** @type {readonly OrderState[]} */ (STEPS[from]).includes(to);

/** A step that the table does not allow. */
export class StepRefused extends Error {
  /**
   * @param {OrderState} from
   * @param {OrderState} to
   */
  constructor(from, to) {
    super(`an order that is ${from} cannot become ${to}`);
    this.name = "StepRefused";
    this.from = from;
    this.to = to;
  }
}

/**
 * The state of an order at `now`, from the last state recorded for it. An order with nothing recorded has not been paid.
 *
 * @param {OrderEvent | undefined} last
 * @param {Date} now
 * @returns {OrderState}
 */
export function stateAt(last, now) {
  if (!last) return "awaiting_payment";
  if (last.state !== "paid") return last.state;
  const minutes = (now.getTime() - Date.parse(last.at)) / 60_000;
  return AFTER_PAYMENT.findLast((later) => minutes >= later.minutes)?.state ?? "paid";
}

/**
 * Every step an order has taken by `now`, with its time: the recorded ones, and after a payment the ones that followed
 * from the clock until the next recorded one.
 *
 * @param {OrderEvent[]} events  in the order they were written
 * @param {Date} now
 * @returns {OrderEvent[]}
 */
export function stepsAt(events, now) {
  return events.flatMap(({ state, at }, index) => {
    /** @type {OrderEvent[]} */
    const recorded = [{ state, at }];
    if (state !== "paid") return recorded;
    const next = events[index + 1];
    const until = next ? Date.parse(next.at) : now.getTime();
    const later = AFTER_PAYMENT.map((step) => ({ state: step.state, time: Date.parse(at) + step.minutes * 60_000 }))
      .filter((step) => step.time <= until)
      .map((step) => ({ state: step.state, at: new Date(step.time).toISOString() }));
    return [...recorded, ...later];
  });
}
