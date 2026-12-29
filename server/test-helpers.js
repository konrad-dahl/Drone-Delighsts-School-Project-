// Shared setup of the API tests: a real HTTP server over an in-memory database, a client that talks to it, and the
// Clerk kit's own token vectors with a stub in place of api.clerk.com.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { localKeys } from "@konrad-dahl/clerk-kit/core";
import { createApp } from "./app.js";
import { createAuth } from "./auth.js";
import { createData } from "./data.js";
import { openDatabase, seedProducts } from "./db.js";
import { demoPeople, products } from "./seed.js";

export const JANE = demoPeople[0].email;
export const LARS = demoPeople[1].email;
export const MAYA = demoPeople[2].email;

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
 */
/** @typedef {Awaited<ReturnType<typeof startApi>>} Api */

/**
 * Starts the API on a free port. `env` picks the sign-in mode; the default is demo mode.
 *
 * @param {ApiOptions} [options]
 */
export async function startApi({ env = { AUTH_MODE: "demo" }, fetchImpl, keys, now, provider } = {}) {
  const db = openDatabase(":memory:");
  seedProducts(db, products);
  const data = createData(db);
  /** @type {string[]} */
  const lines = [];
  /** @type {string[]} */
  const authLines = [];
  const auth = createAuth({ data, env, fetchImpl, keys, now, log: (line) => authLines.push(line) });
  const server = createServer(createApp({ data, auth, provider, log: (line) => lines.push(line) }));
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
