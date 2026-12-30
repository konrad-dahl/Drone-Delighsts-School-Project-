// The API in Clerk mode, with the kit's own token vectors (a fixed key set and a fixed clock) and a stub in place of
// api.clerk.com: no call leaves the test.
import { describe, expect, it, vi } from "vitest";
import { NEW_PERSON_TTL_MS } from "./auth.js";
import { cipher, clerkOptions, clerkStub, clerkUser, CLERK_ID, orderBody, startApi, validToken, vectors } from "./test-helpers.js";

/** The people the database holds. */
/** The users table with what it holds encrypted made readable. */
const rows = (/** @type {import("./test-helpers.js").Api} */ api) =>
  api.db
    .prepare("SELECT clerk_id, email, name FROM users")
    .all()
    .map((row) => ({ clerk_id: row.clerk_id, email: cipher.decrypt(String(row.email)), name: cipher.decrypt(String(row.name)) }));
const ADA = { clerk_id: CLERK_ID, email: "ada@example.com", name: "Ada" };
const orderCount = (/** @type {import("./test-helpers.js").Api} */ api) => Number(api.db.prepare("SELECT count(*) AS n FROM orders").get()?.n);

/**
 * @param {ReturnType<typeof clerkStub>} stub
 * @param {(api: import("./test-helpers.js").Api) => Promise<void>} run
 */
async function withClerk(stub, run) {
  const api = await startApi(clerkOptions(stub));
  try {
    await run(api);
  } finally {
    await api.close();
  }
}

describe("a valid Clerk session token", () => {
  it("signs the person in, answers from Clerk's profile without writing a row, and makes one profile call", async () => {
    const stub = clerkStub();
    await withClerk(stub, async (api) => {
      const first = await api.call("GET", "/api/users/me", { token: validToken });
      expect(first.status).toBe(200);
      expect(first.json).toEqual({
        id: null,
        email: "ada@example.com",
        name: "Ada",
        fullName: "",
        phone: "",
        streetAddress: "",
        apartment: "",
        postalCode: "",
        city: "",
      });
      const second = await api.call("GET", "/api/users/me", { token: validToken });
      expect(second.json).toEqual(first.json);
      expect(stub.state.calls).toEqual([
        { url: `https://api.clerk.com/v1/users/${CLERK_ID}`, method: "GET", authorization: "Bearer sk_test_stub" },
      ]);
      expect(rows(api)).toEqual([]);
    });
  });

  it("is read from the __session cookie too, and Bearer wins when both are sent", async () => {
    await withClerk(clerkStub(), async (api) => {
      const viaCookie = await api.call("GET", "/api/users/me", { headers: { Cookie: `__session=${validToken}` } });
      expect(viaCookie.status).toBe(200);
      const bearerWins = await api.call("GET", "/api/users/me", { token: "not.a.token", headers: { Cookie: `__session=${validToken}` } });
      expect(bearerWins.status).toBe(401);
      const bearerOnly = await api.call("GET", "/api/users/me", { token: validToken, headers: { Cookie: "__session=not.a.token" } });
      expect(bearerOnly.status).toBe(200);
    });
  });

  it("works for the whole API: profile, order, export, and the stored user id is the session's", async () => {
    await withClerk(clerkStub(), async (api) => {
      const put = await api.call("PUT", "/api/users/me", { token: validToken, body: { city: "Lund" } });
      expect(put.json.city).toBe("Lund");
      const me = (await api.call("GET", "/api/users/me", { token: validToken })).json;
      expect(me.id).toBe(put.json.id);
      const order = await api.call("POST", "/api/orders", { token: validToken, body: orderBody() });
      expect(order.status).toBe(201);
      expect(api.db.prepare("SELECT user_id FROM orders").get()?.user_id).toBe(me.id);
      const exported = await api.call("GET", "/api/users/me/export", { token: validToken });
      expect(exported.json.orders).toHaveLength(1);
      expect(exported.json.account.signInId).toBe(CLERK_ID);
    });
  });

  it("links an existing row that has the same verified e-mail and no Clerk id yet", async () => {
    await withClerk(clerkStub(), async (api) => {
      api.data.users.create({ clerkId: null, email: "Ada@Example.com", name: "Ada" });
      const me = await api.call("GET", "/api/users/me", { token: validToken });
      expect(me.status).toBe(200);
      expect(api.db.prepare("SELECT count(*) AS n FROM users").get()?.n).toBe(1);
      expect(api.db.prepare("SELECT clerk_id FROM users").get()?.clerk_id).toBe(CLERK_ID);
    });
  });

  it("stays anonymous when the e-mail is not verified, missing, or linked to another Clerk user", async () => {
    const unverified = clerkUser({ email_addresses: [{ id: "idn_1", email_address: "ada@example.com", verification: { status: "unverified" } }] });
    const none = clerkUser({ primary_email_address_id: null, email_addresses: [] });
    for (const profile of [unverified, none]) {
      await withClerk(clerkStub({ profile }), async (api) => {
        expect((await api.call("GET", "/api/users/me", { token: validToken })).status).toBe(401);
        expect(api.db.prepare("SELECT count(*) AS n FROM users").get()?.n).toBe(0);
      });
    }
    await withClerk(clerkStub(), async (api) => {
      api.data.users.create({ clerkId: "user_other", email: "ada@example.com", name: "Someone" });
      expect((await api.call("GET", "/api/users/me", { token: validToken })).status).toBe(401);
    });
  });

  it("relinks a row whose Clerk user is gone to the new Clerk user, keeping the row", async () => {
    await withClerk(clerkStub({ others: { user_gone: 404 } }), async (api) => {
      api.data.users.create({ clerkId: "user_gone", email: "ada@example.com", name: "Someone" });
      const r = await api.call("GET", "/api/users/me", { token: validToken });
      expect(r.status).toBe(200);
      expect(api.db.prepare("SELECT count(*) AS n FROM users").get()?.n).toBe(1);
      expect(api.db.prepare("SELECT clerk_id AS c FROM users").get()?.c).toBe(CLERK_ID);
    });
  });

  it("answers 503 and relinks nothing when Clerk cannot say whether the old Clerk user exists", async () => {
    await withClerk(clerkStub({ others: { user_maybe: 500 } }), async (api) => {
      api.data.users.create({ clerkId: "user_maybe", email: "ada@example.com", name: "Someone" });
      expect((await api.call("GET", "/api/users/me", { token: validToken })).status).toBe(503);
      expect(api.db.prepare("SELECT clerk_id AS c FROM users").get()?.c).toBe("user_maybe");
    });
  });

  it("answers 503 and writes nothing when Clerk cannot be asked for the profile", async () => {
    await withClerk(clerkStub({ profileStatus: 503 }), async (api) => {
      const r = await api.call("GET", "/api/users/me", { token: validToken });
      expect(r.status).toBe(503);
      expect(r.json.error).toBe("unavailable");
      expect(api.db.prepare("SELECT count(*) AS n FROM users").get()?.n).toBe(0);
    });
  });
});

describe("a token the kit's vectors mark as bad", () => {
  it("is anonymous: every refused case answers 401 with no detail", async () => {
    const refused = vectors.cases.filter((c) => !c.expect.ok);
    expect(refused.length).toBeGreaterThanOrEqual(10);
    const stub = clerkStub();
    await withClerk(stub, async (api) => {
      for (const c of refused) {
        const r = await api.call("GET", "/api/users/me", { token: c.token });
        expect(r.status, c.name).toBe(401);
        expect(r.text, c.name).toBe('{"error":"unauthorized"}');
      }
      expect(stub.state.calls).toEqual([]);
      expect(api.authLines.some((l) => l === "refused expired")).toBe(true);
    });
  });

  it("is accepted in every case the vectors mark as good", async () => {
    const good = vectors.cases.filter((c) => c.expect.ok);
    await withClerk(clerkStub(), async (api) => {
      for (const c of good) expect((await api.call("GET", "/api/users/me", { token: c.token })).status, c.name).toBe(200);
    });
  });

  it("does not open the public routes' neighbours: no token, no data", async () => {
    await withClerk(clerkStub(), async (api) => {
      for (const path of ["/api/users/me", "/api/orders", "/api/users/me/export"]) {
        expect((await api.call("GET", path)).status).toBe(401);
      }
      expect((await api.call("GET", "/api/products")).status).toBe(200);
    });
  });
});

describe("a person with no row yet", () => {
  it("browses every page that reads and gets no row", async () => {
    const stub = clerkStub();
    await withClerk(stub, async (api) => {
      expect((await api.call("GET", "/api/users/me", { token: validToken })).status).toBe(200);
      expect(await api.call("GET", "/api/orders", { token: validToken })).toMatchObject({ status: 200, json: [] });
      for (const key of ["1", "6e5f8a0e-0000-4000-8000-0123456789ab"]) {
        expect((await api.call("GET", `/api/orders/${key}`, { token: validToken })).status).toBe(404);
      }
      const exported = await api.call("GET", "/api/users/me/export", { token: validToken });
      expect(exported.json).toMatchObject({ account: { email: "ada@example.com", signInId: CLERK_ID, createdAt: null }, orders: [] });
      expect(rows(api)).toEqual([]);
      expect(stub.state.calls).toHaveLength(1);
    });
  });

  it("gets one at the first saved profile, and not from a profile that is refused", async () => {
    await withClerk(clerkStub(), async (api) => {
      expect((await api.call("PUT", "/api/users/me", { token: validToken, body: { postalCode: "x" } })).status).toBe(400);
      expect(rows(api)).toEqual([]);
      const put = await api.call("PUT", "/api/users/me", { token: validToken, body: { city: "Lund" } });
      expect(put.json).toMatchObject({ id: expect.any(Number), email: "ada@example.com", name: "Ada", city: "Lund" });
      expect(rows(api)).toEqual([ADA]);
    });
  });

  it("gets one at the first order, once however often it is sent, and not from an order that is refused", async () => {
    await withClerk(clerkStub(), async (api) => {
      await api.call("GET", "/api/users/me", { token: validToken });
      expect((await api.call("POST", "/api/orders", { token: validToken, body: orderBody({ items: [] }) })).status).toBe(400);
      const badKey = { "Idempotency-Key": "short" };
      expect((await api.call("POST", "/api/orders", { token: validToken, body: orderBody(), headers: badKey })).status).toBe(400);
      expect(rows(api)).toEqual([]);

      const headers = { "Idempotency-Key": "first-order-0123456789" };
      const send = () => api.call("POST", "/api/orders", { token: validToken, body: orderBody(), headers });
      const answers = await Promise.all([send(), send(), send()]);
      expect(answers.map((a) => a.status).sort()).toEqual([200, 200, 201]);
      expect(rows(api)).toEqual([ADA]);
      expect(orderCount(api)).toBe(1);
    });
  });

  it("is asked about again once Clerk's answer is a minute old", async () => {
    const stub = clerkStub();
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      await withClerk(stub, async (api) => {
        const me = () => api.call("GET", "/api/users/me", { token: validToken });
        await me();
        clock.mockReturnValue(1_000_000 + NEW_PERSON_TTL_MS - 1);
        await me();
        expect(stub.state.calls).toHaveLength(1);
        stub.state.profile = clerkUser({ first_name: "Adele" });
        clock.mockReturnValue(1_000_000 + NEW_PERSON_TTL_MS);
        expect((await me()).json.name).toBe("Adele");
        expect(stub.state.calls).toHaveLength(2);
      });
    } finally {
      clock.mockRestore();
    }
  });
});

describe("deleting the data here and keeping the shared sign-in", () => {
  it("removes this site's rows, asks Clerk to delete nothing and writes no new row afterwards", async () => {
    const stub = clerkStub();
    await withClerk(stub, async (api) => {
      await api.call("PUT", "/api/users/me", { token: validToken, body: { city: "Lund" } });
      await api.call("POST", "/api/orders", { token: validToken, body: orderBody() });
      expect(rows(api)).toEqual([ADA]);

      const del = await api.call("DELETE", "/api/users/me/data", { token: validToken });
      expect(del).toMatchObject({ status: 200, json: { deleted: true } });
      expect(rows(api)).toEqual([]);
      expect(orderCount(api)).toBe(0);
      expect(api.db.prepare("SELECT count(*) AS n FROM order_items").get()?.n).toBe(0);
      expect(stub.state.calls.filter((c) => c.method === "DELETE")).toEqual([]);

      // The sign-in still works, and using it brings nothing back.
      const me = await api.call("GET", "/api/users/me", { token: validToken });
      expect(me).toMatchObject({ status: 200, json: { id: null, email: "ada@example.com", city: "" } });
      expect(rows(api)).toEqual([]);
    });
  });

  it("answers 200 for a person with no row, and forgets what it held about them", async () => {
    const stub = clerkStub();
    await withClerk(stub, async (api) => {
      await api.call("GET", "/api/users/me", { token: validToken });
      expect((await api.call("DELETE", "/api/users/me/data", { token: validToken })).status).toBe(200);
      await api.call("GET", "/api/users/me", { token: validToken });
      expect(stub.state.calls.map((c) => c.method)).toEqual(["GET", "GET"]);
      expect(rows(api)).toEqual([]);
    });
  });
});

describe("deleting the account in Clerk mode", () => {
  it("deletes the rows first and the Clerk user last, through the kit: both are gone", async () => {
    const stub = clerkStub();
    await withClerk(stub, async (api) => {
      await api.call("POST", "/api/orders", { token: validToken, body: orderBody() });
      const del = await api.call("DELETE", "/api/users/me", { token: validToken });
      expect(del).toMatchObject({ status: 200, json: { deleted: true } });
      expect(stub.state.calls.at(-1)).toEqual({ url: `https://api.clerk.com/v1/users/${CLERK_ID}`, method: "DELETE", authorization: "Bearer sk_test_stub" });
      expect(api.db.prepare("SELECT count(*) AS n FROM users").get()?.n).toBe(0);
      expect(api.db.prepare("SELECT count(*) AS n FROM orders").get()?.n).toBe(0);
    });
  });

  it("answers 502 when Clerk refuses, and the signed-in person can repeat it", async () => {
    const stub = clerkStub({ deleteStatus: 503 });
    await withClerk(stub, async (api) => {
      await api.call("POST", "/api/orders", { token: validToken, body: orderBody() });
      const failed = await api.call("DELETE", "/api/users/me", { token: validToken });
      expect(failed.status).toBe(502);
      expect(failed.json.error).toBe("identity_not_deleted");
      expect(failed.json.message.length).toBeLessThan(120);
      expect(failed.text).not.toMatch(/sk_test|Bearer|503/);
      // the data is gone already; the session is still good
      expect(api.db.prepare("SELECT count(*) AS n FROM orders").get()?.n).toBe(0);
      expect((await api.call("GET", "/api/users/me", { token: validToken })).status).toBe(200);

      stub.state.deleteStatus = 200;
      const again = await api.call("DELETE", "/api/users/me", { token: validToken });
      expect(again).toMatchObject({ status: 200, json: { deleted: true } });
      expect(api.db.prepare("SELECT count(*) AS n FROM users").get()?.n).toBe(0);
    });
  });

  it("deletes the Clerk user of a person who has no row", async () => {
    const stub = clerkStub();
    await withClerk(stub, async (api) => {
      expect((await api.call("DELETE", "/api/users/me", { token: validToken })).status).toBe(200);
      expect(stub.state.calls.map((c) => c.method)).toEqual(["GET", "DELETE"]);
      expect(rows(api)).toEqual([]);
    });
  });

  it("counts a Clerk user that is gone already as deleted, and answers 502 when Clerk cannot be reached", async () => {
    await withClerk(clerkStub({ deleteStatus: 404 }), async (api) => {
      expect((await api.call("DELETE", "/api/users/me", { token: validToken })).status).toBe(200);
    });
    const stub = clerkStub();
    /** @type {typeof fetch} */
    const unreachable = async (url, init) => {
      if (init?.method === "DELETE") throw new TypeError("fetch failed");
      return stub(url, init);
    };
    const api = await startApi({ ...clerkOptions(stub), fetchImpl: unreachable });
    try {
      expect((await api.call("DELETE", "/api/users/me", { token: validToken })).status).toBe(502);
    } finally {
      await api.close();
    }
  });
});

describe("the health check of sign-in", () => {
  it("fetches the instance's key set through the kit and reports it", async () => {
    /** @type {string[]} */
    const seen = [];
    /** @type {typeof fetch} */
    const okFetch = async (url) => {
      seen.push(String(url));
      return Response.json(vectors.jwks);
    };
    let api = await startApi({ ...clerkOptions(clerkStub()), fetchImpl: okFetch });
    try {
      const r = await api.call("GET", "/api/health/auth");
      expect(r.status).toBe(200);
      expect(r.json).toMatchObject({ ok: true, mode: "clerk" });
      expect(seen).toEqual([`${vectors.issuer}/.well-known/jwks.json`]);
    } finally {
      await api.close();
    }
    api = await startApi({ ...clerkOptions(clerkStub()), fetchImpl: async () => new Response(null, { status: 502 }) });
    try {
      const r = await api.call("GET", "/api/health/auth");
      expect(r.status).toBe(503);
      expect(r.json.ok).toBe(false);
    } finally {
      await api.close();
    }
  });

  it("answers a burst of callers from one call to Clerk", async () => {
    let calls = 0;
    const countingFetch = async () => {
      calls += 1;
      return Response.json(vectors.jwks);
    };
    const api = await startApi({ ...clerkOptions(clerkStub()), fetchImpl: countingFetch });
    try {
      const answers = await Promise.all(Array.from({ length: 8 }, () => api.call("GET", "/api/health/auth")));
      expect(answers.every((r) => r.status === 200)).toBe(true);
      await api.call("GET", "/api/health/auth");
      expect(calls).toBe(1);
    } finally {
      await api.close();
    }
  });
});
