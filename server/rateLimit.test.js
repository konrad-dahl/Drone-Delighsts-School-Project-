// The request limits: one person and one address each get so many requests a window, and then 429.
import { afterEach, describe, expect, it } from "vitest";
import { clientAddress, createRateLimit, PER_ADDRESS, PER_PERSON } from "./rateLimit.js";
import { JANE, LARS, startApi } from "./test-helpers.js";

/** @typedef {import("./test-helpers.js").Api} Api */

/** @type {Api[]} */
const apis = [];
afterEach(async () => {
  for (const api of apis.splice(0)) await api.close();
});

async function start(/** @type {import("./test-helpers.js").ApiOptions} */ options = {}) {
  const api = await startApi(options);
  apis.push(api);
  return api;
}

/** A request as the reverse proxy passes it on from this address. */
const from = (/** @type {string} */ address, /** @type {string | undefined} */ as = undefined) => ({
  as,
  headers: { "X-Forwarded-For": address },
});

/** The statuses of `count` requests, one after another. */
async function statuses(/** @type {Api} */ api, /** @type {number} */ count, /** @type {string} */ path, /** @type {ReturnType<typeof from>} */ options) {
  const seen = [];
  for (let i = 0; i < count; i++) seen.push((await api.call("GET", path, options)).status);
  return seen;
}

describe("the limit on one person", () => {
  it("answers 429 past it, wherever the person asks from, and leaves others be", async () => {
    const api = await start();
    const seen = await statuses(api, PER_PERSON, "/api/users/me", from("203.0.113.1", JANE));
    expect(new Set(seen)).toEqual(new Set([200]));

    const over = await api.call("GET", "/api/users/me", from("203.0.113.1", JANE));
    expect(over.status).toBe(429);
    expect(over.json.error).toBe("too_many_requests");
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(over.headers.get("retry-after"))).toBeLessThanOrEqual(60);

    expect((await api.call("GET", "/api/users/me", from("198.51.100.2", JANE))).status).toBe(429);
    expect((await api.call("GET", "/api/users/me", from("203.0.113.1", LARS))).status).toBe(200);
  });

  it("writes nothing for a request it turns down", async () => {
    const api = await start({ limits: { perPerson: 1 } });
    await api.call("GET", "/api/users/me", { as: JANE });
    const put = await api.call("PUT", "/api/users/me", { as: JANE, body: { city: "Uppsala" } });
    expect(put.status).toBe(429);
    expect(api.data.users.findByEmail(JANE)?.city).toBe("");
  });
});

describe("the limit on one address", () => {
  it("answers 429 past it, to anyone at that address, and leaves other addresses be", async () => {
    const api = await start();
    const seen = await statuses(api, PER_ADDRESS, "/api/products", from("203.0.113.1"));
    expect(new Set(seen)).toEqual(new Set([200]));

    const over = await api.call("GET", "/api/products", from("203.0.113.1"));
    expect(over.status).toBe(429);
    expect(over.headers.get("retry-after")).toBeTruthy();
    // Signed in or not, and on a path that leads nowhere.
    expect((await api.call("GET", "/api/users/me", from("203.0.113.1", LARS))).status).toBe(429);
    expect((await api.call("GET", "/api/nothing", from("203.0.113.1"))).status).toBe(429);

    expect((await api.call("GET", "/api/products", from("198.51.100.2"))).status).toBe(200);
  });

  it("is counted by what the proxy saw, not by what the caller wrote before it", async () => {
    const api = await start({ limits: { perAddress: 2 } });
    const seen = [];
    for (const claimed of ["1.1.1.1", "2.2.2.2", "3.3.3.3"]) {
      seen.push((await api.call("GET", "/api/products", from(`${claimed}, 203.0.113.1`))).status);
    }
    expect(seen).toEqual([200, 200, 429]);
  });

  it("counts requests that are refused for want of a sign-in", async () => {
    const api = await start({ limits: { perAddress: 2 } });
    expect(await statuses(api, 3, "/api/users/me", from("203.0.113.1"))).toEqual([401, 401, 429]);
  });
});

describe("the window", () => {
  it("starts over when it has passed, and says how long is left until then", () => {
    let now = 1000;
    const limit = createRateLimit({ limit: 2, windowMs: 60_000, now: () => now });
    expect([limit("a"), limit("a"), limit("b")]).toEqual([0, 0, 0]);
    expect(limit("a")).toBe(60);
    now += 45_000;
    expect(limit("a")).toBe(15);
    now += 15_000;
    expect(limit("a")).toBe(0);
  });
});

describe("an address", () => {
  const address = (/** @type {string | undefined} */ forwarded, remoteAddress = "172.18.0.2") =>
    clientAddress(
      /** @type {import("node:http").IncomingMessage} */ (
        /** @type {unknown} */ ({ headers: forwarded ? { "x-forwarded-for": forwarded } : {}, socket: { remoteAddress } })
      ),
    );

  it("is the connection's own without the proxy's header, an IPv4 one written as such", () => {
    expect(address(undefined, "::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(address(undefined)).toBe("172.18.0.2");
  });

  it("is the first four groups of an IPv6 one, however it is written", () => {
    const one = address("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(one).toBe("2001:db8:1:2::/64");
    expect(address("2001:0DB8:0001:0002::1")).toBe(one);
    expect(address("2001:db8:1:3::1")).not.toBe(one);
    expect(address("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(address("::1")).toBe("0:0:0:0::/64");
  });
});
