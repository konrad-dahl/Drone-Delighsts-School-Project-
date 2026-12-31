// The daily check against Stripe's sandbox (stripe-check.js): it sees a wrong answer, and never leaves a payment page open.
import { describe, expect, it, vi } from "vitest";
import { checkSandbox } from "./stripe-check.js";

/** @param {object} [read] what the page says when it is read back */
const sandbox = (read = {}) => {
  const page = { id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1", status: "open", payment_status: "unpaid", amount_total: 8900, currency: "sek" };
  return /** @type {any} */ ({
    createSession: vi.fn(async () => page),
    getSession: vi.fn(async () => ({ ...page, ...read })),
    expireSession: vi.fn(async () => ({ ...page, status: "expired" })),
  });
};

describe("the check against the real sandbox", () => {
  it("finds nothing wrong with the answers the shop is written for, and closes its page", async () => {
    const stripe = sandbox();
    expect(await checkSandbox(stripe)).toEqual([]);
    expect(stripe.expireSession).toHaveBeenCalledWith("cs_1");
  });

  it("says so when the price comes back in another currency, as it once did for visitors abroad", async () => {
    expect(await checkSandbox(sandbox({ amount_total: 812, currency: "eur" }))).toEqual(["the page asks for 812 eur"]);
  });

  it("closes its page when reading it fails", async () => {
    const stripe = sandbox();
    stripe.getSession.mockRejectedValue(new Error("no answer"));
    await expect(checkSandbox(stripe)).rejects.toThrow("no answer");
    expect(stripe.expireSession).toHaveBeenCalledOnce();
  });
});
