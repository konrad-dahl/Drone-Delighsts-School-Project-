// Starts the API. Environment: PORT (3001), HOST (0.0.0.0), DATA_DIR (/data), and the Clerk kit's AUTH_MODE,
// CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, AUTH_ALLOWED_ORIGINS, AUTH_DEMO_IN_PRODUCTION; for payment on Stripe's page
// STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and SITE_URL.
import { createServer } from "node:http";
import { join } from "node:path";
import { createApp } from "./app.js";
import { createAuth } from "./auth.js";
import { createCheckout } from "./checkout.js";
import { createData } from "./data.js";
import { openDatabase, seedProducts } from "./db.js";
import { startRetention } from "./retention.js";
import { products } from "./seed.js";
import { createStripe, stripeSettings } from "./stripe.js";
import { startSweep } from "./sweep.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";
const dataDir = process.env.DATA_DIR ?? "/data";

const db = openDatabase(join(dataDir, "drone-delights.db"));
seedProducts(db, products);
const data = createData(db);

let auth;
let stripe;
try {
  auth = createAuth({ data, env: process.env, log: (line) => console.warn(`[auth] ${line}`) });
  stripe = stripeSettings(process.env, auth.allowedOrigins);
} catch (error) {
  // A production process with a missing key, an empty origin list or an unguarded demo mode stops here, and so does
  // any process with half a Stripe setup or a key that could take real money.
  console.error(`[drone-delights] ${error instanceof Error ? error.message : "configuration error"}`);
  process.exit(1);
}
if (auth.mode === "demo") console.warn("[drone-delights] AUTH_MODE=demo: the demo people sign in without Clerk");

// Before the first request, so that nothing past its time is ever served.
const stopRetention = startRetention({ data, log: (line) => console.log(`[drone-delights] ${line}`) });

// With Stripe's keys the customer pays on Stripe's page; without them the payment is simulated.
const log = (/** @type {string} */ line) => console.log(`[drone-delights] ${line}`);
const checkout = stripe ? createCheckout({ data, stripe: createStripe(stripe), log }) : null;
if (checkout) console.log("[drone-delights] payments: Stripe, test mode");
const stopSweep = checkout ? startSweep({ checkout, log }) : () => {};

const server = createServer(createApp({ data, auth, checkout }));
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.listen(port, host, () => console.log(`[drone-delights] API on ${host}:${port}, auth ${auth.mode}, data ${dataDir}`));

function stop() {
  stopRetention();
  stopSweep();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
