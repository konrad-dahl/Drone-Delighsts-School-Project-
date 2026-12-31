import { describe, expect, it } from "vitest";
import { dictionary } from "../i18n/dictionary";
import { STATES } from "../../server/orderStates.js";
import { canChange, isPayable, stateText } from "./orderState";

const order = (state: (typeof STATES)[number], expired = false, payment: Parameters<typeof isPayable>[0]["payment"] = { method: "stripe" }) => ({
  state,
  expired,
  payment,
});

describe("an order on the pages", () => {
  it("can be paid while it waits or after a failed payment, on Stripe's page and until its time has run out", () => {
    expect(STATES.filter((state) => isPayable(order(state)))).toEqual(["awaiting_payment", "payment_failed"]);
    expect(isPayable(order("payment_failed", true))).toBe(false);
    expect(isPayable(order("payment_failed", false, { method: "card", cardLast4: "4242" }))).toBe(false);
  });

  it("is asked about until nothing can change any more", () => {
    const still = STATES.filter((state) => !canChange(order(state)));
    expect(still).toEqual(["delivered", "cancelled", "refunded", "refund_failed"]);
    expect(canChange(order("payment_failed", true))).toBe(false);
  });

  it("says that its time has run out in place of its state", () => {
    const t = dictionary.en;
    expect(stateText(order("payment_failed"), t)).toBe(t.profile.states.payment_failed);
    expect(stateText(order("payment_failed", true), t)).toBe(t.profile.expired);
  });
});
