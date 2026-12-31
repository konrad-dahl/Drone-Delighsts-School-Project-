// Asks the real Stripe sandbox whether the shop's own calls still work: opens a payment page for a made-up order, reads
// it back and closes it. Nothing is paid and no order is made. The tests use a stand-in for Stripe, which answers what it
// was written to answer; this is where a change at Stripe shows.
//   node server/stripe-check.js        in the API's container, once a day; exits with 1 and one line when something is off
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { API_VERSION, createStripe, stripeSettings } from "./stripe.js";

const PRICE = 89;

/**
 * @param {Pick<import("./stripe.js").Stripe, "createSession" | "getSession" | "expireSession">} stripe
 * @returns {Promise<string[]>}  what was not as the shop needs it, empty when all is well
 */
export async function checkSandbox(stripe) {
  /** @type {string[]} */
  const wrong = [];
  const expect = (/** @type {boolean} */ holds, /** @type {string} */ what) => void (holds || wrong.push(what));
  const order = /** @type {import("./data.js").Order} */ (/** @type {unknown} */ ({ uuid: randomUUID(), items: [{ name: "Sandbox check", price: PRICE, quantity: 1 }] }));

  const made = await stripe.createSession(order, { lang: "sv", attempt: 1 });
  try {
    expect(typeof made.url === "string" && URL.canParse(made.url) && new URL(made.url).protocol === "https:", "a new payment page has no address");
    const read = await stripe.getSession(made.id);
    expect(read.id === made.id && read.status === "open", `the page is ${read.status}, not open`);
    expect(read.payment_status === "unpaid", `the page counts as ${read.payment_status} before anybody has paid`);
    expect(read.amount_total === PRICE * 100 && read.currency === "sek", `the page asks for ${read.amount_total} ${read.currency}`);
  } finally {
    // Whatever was wrong above, no page stays open
    const closed = await stripe.expireSession(made.id);
    expect(closed.status === "expired", `the page is ${closed.status} after it was closed`);
  }
  return wrong;
}

async function main() {
  const settings = stripeSettings(process.env, (process.env.AUTH_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean));
  if (!settings) throw new Error("no Stripe key is set, so there is nothing to check");
  const wrong = await checkSandbox(createStripe(settings));
  if (wrong.length) throw new Error(wrong.join("; "));
  console.log(`Stripe's sandbox answers as the shop expects (API ${API_VERSION})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`stripe check: ${error instanceof Error ? error.message : "failed"}`);
    process.exitCode = 1;
  });
}
