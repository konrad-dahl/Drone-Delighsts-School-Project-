// Starts the API. Environment: PORT (3001), HOST (0.0.0.0), DATA_DIR (/data), and the Clerk kit's AUTH_MODE,
// CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, AUTH_ALLOWED_ORIGINS, AUTH_DEMO_IN_PRODUCTION.
import { createServer } from "node:http";
import { join } from "node:path";
import { createApp } from "./app.js";
import { createAuth } from "./auth.js";
import { createData } from "./data.js";
import { openDatabase, seedProducts } from "./db.js";
import { startRetention } from "./retention.js";
import { products } from "./seed.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";
const dataDir = process.env.DATA_DIR ?? "/data";

const db = openDatabase(join(dataDir, "drone-delights.db"));
seedProducts(db, products);
const data = createData(db);

let auth;
try {
  auth = createAuth({ data, env: process.env, log: (line) => console.warn(`[auth] ${line}`) });
} catch (error) {
  // A production process with a missing key, an empty origin list or an unguarded demo mode stops here.
  console.error(`[drone-delights] ${error instanceof Error ? error.message : "configuration error"}`);
  process.exit(1);
}
if (auth.mode === "demo") console.warn("[drone-delights] AUTH_MODE=demo: the demo people sign in without Clerk");

// Before the first request, so that nothing past its time is ever served.
const stopRetention = startRetention({ data, log: (line) => console.log(`[drone-delights] ${line}`) });

const server = createServer(createApp({ data, auth }));
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.listen(port, host, () => console.log(`[drone-delights] API on ${host}:${port}, auth ${auth.mode}, data ${dataDir}`));

function stop() {
  stopRetention();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
