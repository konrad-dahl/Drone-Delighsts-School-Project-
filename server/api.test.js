// The API in demo mode: the public routes, the 401 on every other route, the profile, the orders, the isolation of one
// person's data from another's, the export and the deletion.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedProducts } from "./db.js";
import { products } from "./seed.js";
import { cipher, JANE, LARS, MAYA, orderBody, startApi } from "./test-helpers.js";

/** @typedef {import("./data.js").Order} Order */

/** @type {import("./test-helpers.js").Api} */
let api;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api.close());

const FORBIDDEN = /password|cardNumber|card_number|cvc|cvv/i;

describe("public routes", () => {
  it("lists the menu and one dish without signing in", async () => {
    const list = await api.call("GET", "/api/products");
    expect(list.status).toBe(200);
    expect(list.json).toHaveLength(23);
    expect(list.json[0]).toEqual({
      id: 1,
      name: "Crispy Dumplings",
      nameSv: "Friterade dumplings",
      category: "starter",
      price: 45,
      image: "asian-crisps.png",
      description: expect.any(String),
      descriptionSv: "Gyllene, friterade och fyllda dumplings med söt chilidipp – levererade med precision.",
    });
    const one = await api.call("GET", "/api/products/2");
    expect(one.status).toBe(200);
    expect(one.json).toMatchObject({ id: 2, name: "Classic Burger", price: 99 });
    expect((await api.call("GET", "/api/products/9999")).status).toBe(404);
    expect((await api.call("GET", "/api/products/abc")).status).toBe(404);
  });

  it("answers 405 to every write on the products, signed in or not", async () => {
    for (const path of ["/api/products", "/api/products/1"]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        for (const as of [undefined, JANE]) {
          const r = await api.call(method, path, { as, body: method === "DELETE" ? undefined : { name: "x" } });
          expect(r.status, `${method} ${path} as ${as}`).toBe(405);
          expect(r.headers.get("allow")).toContain("GET");
        }
      }
    }
    expect((await api.call("GET", "/api/products")).json).toHaveLength(23);
  });

  it("reports that the process is up, and the state of sign-in", async () => {
    expect(await api.call("GET", "/api/health")).toMatchObject({ status: 200, json: { status: "ok" } });
    expect(await api.call("GET", "/api/health/auth")).toMatchObject({ status: 200, json: { ok: true, mode: "demo" } });
  });

  it("answers 503 on health when the database cannot be read", async () => {
    const broken = await startApi();
    broken.db.exec("ALTER TABLE products RENAME TO gone");
    expect(await broken.call("GET", "/api/health")).toMatchObject({ status: 503, json: { status: "unavailable" } });
    await broken.close();
  });

  it("logs what an unexpected error said and where, and tells the caller nothing of it", async () => {
    const broken = await startApi();
    broken.db.exec("ALTER TABLE products RENAME TO gone");
    expect(await broken.call("GET", "/api/products")).toMatchObject({ status: 500, text: '{"error":"server_error"}' });
    expect(broken.lines).toContainEqual(expect.stringMatching(/^server error Error ERR_SQLITE_ERROR: no such table: products \(at .*data\.js:\d+/));
    await broken.close();
  });

  it("leaves a health check out of the log, unless it goes wrong", async () => {
    const own = await startApi();
    await own.call("GET", "/api/health");
    await own.call("GET", "/api/health/auth");
    expect(own.lines).toEqual([]);
    await own.call("POST", "/api/health");
    own.db.exec("ALTER TABLE products RENAME TO gone");
    await own.call("GET", "/api/health");
    expect(own.lines.filter((line) => / \/api\/health (405|503) /.test(line))).toHaveLength(2);
    await own.close();
  });

  it("leaves the headers of the edge to the edge", async () => {
    const { headers } = await api.call("GET", "/api/health");
    expect(headers.get("x-content-type-options")).toBeNull();
    expect(headers.get("referrer-policy")).toBeNull();
    expect(headers.get("cache-control")).toBe("no-store");
  });

  it("places no order when the total the customer was shown is not what it would cost", async () => {
    const own = await startApi();
    const order = (/** @type {unknown} */ expectedTotal, key = "a".repeat(32)) =>
      own.call("POST", "/api/orders", { as: JANE, body: orderBody({ expectedTotal }), headers: { "Idempotency-Key": key } });
    expect(await order(188)).toMatchObject({ status: 409, json: { error: "price_changed" } });
    expect((await own.call("GET", "/api/orders", { as: JANE })).json).toEqual([]);
    expect(await order("189")).toMatchObject({ status: 400, json: { fields: { expectedTotal: expect.any(String) } } });
    expect(await order(189)).toMatchObject({ status: 201, json: { total: 189 } });
    // The order is placed: sent again after a price change, it is that order and no second one.
    own.db.exec("UPDATE products SET price = price + 1");
    expect(await order(192)).toMatchObject({ status: 200, json: { total: 189 } });
    expect(await order(189, "b".repeat(32))).toMatchObject({ status: 409 });
    expect((await own.call("GET", "/api/orders", { as: JANE })).json).toHaveLength(1);
    await own.close();
  });

  it("answers 404 to everything else, json-server's old routes included", async () => {
    const paths = ["/", "/api", "/api/", "/api/users", "/api/users/1", "/api/orders/1/items", "/users", "/orders", "/api/nope", "//api/products", "/api/products/1/extra", "/api/%2e%2e/users"];
    for (const path of paths) {
      for (const as of [undefined, JANE]) {
        const r = await api.call("GET", path, { as });
        expect(r.status, `GET ${path}`).toBe(404);
        expect(r.json).toEqual({ error: "not_found" });
      }
    }
  });
});

describe("anonymous callers", () => {
  const protectedRoutes = [
    ["GET", "/api/users/me"],
    ["PUT", "/api/users/me"],
    ["DELETE", "/api/users/me"],
    ["DELETE", "/api/users/me/data"],
    ["GET", "/api/users/me/export"],
    ["GET", "/api/orders"],
    ["POST", "/api/orders"],
    ["GET", "/api/orders/1"],
    ["GET", "/api/orders/6868"],
    ["POST", "/api/users/me"],
    ["PATCH", "/api/orders/1"],
  ];

  it("get 401 with no detail on every route that is not products or health", async () => {
    for (const [method, path] of protectedRoutes) {
      const r = await api.call(method, path, { body: method === "GET" || method === "DELETE" ? undefined : {} });
      expect(r.status, `${method} ${path}`).toBe(401);
      expect(r.text, `${method} ${path}`).toBe('{"error":"unauthorized"}');
    }
  });

  it("stay anonymous with a header or cookie that names nobody", async () => {
    /** @type {Record<string, string>[]} */
    const attempts = [{ "X-Demo-User": "nobody@example.com" }, { Cookie: "demo_user=nobody%40example.com" }, { Cookie: "demo_user=" }, { Authorization: "Basic YTpi" }];
    for (const headers of attempts) {
      expect((await api.call("GET", "/api/users/me", { headers })).status).toBe(401);
    }
  });
});

describe("the signed-in person", () => {
  it("reads the own profile, and it holds no password", async () => {
    const r = await api.call("GET", "/api/users/me", { as: LARS });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({
      id: expect.any(Number),
      email: LARS,
      name: "Lars",
      fullName: "Lars Svensson",
      phone: "0701234567",
      streetAddress: "Flygvägen 12",
      apartment: "2A",
      postalCode: "112 23",
      city: "Stockholm",
    });
    expect(r.text).not.toMatch(FORBIDDEN);
  });

  it("signs in with the demo_user cookie as well as the header", async () => {
    const r = await api.call("GET", "/api/users/me", { headers: { Cookie: `demo_user=${encodeURIComponent(MAYA)}` } });
    expect(r.status).toBe(200);
    expect(r.json.email).toBe(MAYA);
  });

  it("updates the delivery profile and nothing else", async () => {
    const before = (await api.call("GET", "/api/users/me", { as: JANE })).json;
    const put = await api.call("PUT", "/api/users/me", {
      as: JANE,
      body: { fullName: "  Jane Drone ", phone: "070-123 45 67", streetAddress: "Flightpath Street 42", apartment: "3B", postalCode: "11223", city: "Stockholm" },
    });
    expect(put.status).toBe(200);
    expect(put.json).toMatchObject({ id: before.id, email: JANE, name: before.name, fullName: "Jane Drone", phone: "070-123 45 67", city: "Stockholm" });
    // fields that are left out keep their value
    const partial = await api.call("PUT", "/api/users/me", { as: JANE, body: { city: "Malmö" } });
    expect(partial.json).toMatchObject({ fullName: "Jane Drone", streetAddress: "Flightpath Street 42", city: "Malmö" });
    expect((await api.call("GET", "/api/users/me", { as: JANE })).json.city).toBe("Malmö");
  });

  it("refuses an update with an unknown field, a too long string or a bad format", async () => {
    const before = (await api.call("GET", "/api/users/me", { as: JANE })).json;
    const bad = [
      { email: "x@example.com" },
      { id: 99 },
      { clerkId: "user_x" },
      { password: "hunter2" },
      { fullName: "x".repeat(101) },
      { streetAddress: "x".repeat(121) },
      { apartment: "x".repeat(41) },
      { city: "x".repeat(81) },
      { phone: "12" },
      { postalCode: "ABCDE" },
      { phone: "0812345" },
      { fullName: 5 },
      { fullName: "Line\nbreak" },
    ];
    for (const body of bad) {
      const r = await api.call("PUT", "/api/users/me", { as: JANE, body });
      expect(r.status, JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(r.json.error).toBe("invalid_request");
      expect(Object.keys(r.json.fields).length).toBeGreaterThan(0);
    }
    expect((await api.call("PUT", "/api/users/me", { as: JANE, body: [] })).status).toBe(400);
    expect((await api.call("PUT", "/api/users/me", { as: JANE, raw: "not json", headers: { "Content-Type": "application/json" } })).status).toBe(400);
    expect((await api.call("PUT", "/api/users/me", { as: JANE, raw: "{}", headers: { "Content-Type": "text/plain" } })).status).toBe(415);
    expect((await api.call("GET", "/api/users/me", { as: JANE })).json).toEqual(before);
  });

  it("limits a request body to 16 KB", async () => {
    const r = await api.call("PUT", "/api/users/me", { as: JANE, body: { fullName: "x".repeat(20 * 1024) } });
    expect(r.status).toBe(413);
  });
});

describe("orders", () => {
  it("computes the total itself, snapshots name and price, and stamps uuid and time", async () => {
    const r = await api.call("POST", "/api/orders", {
      as: JANE,
      body: orderBody({
        total: 1,
        totalPrice: 1,
        items: [
          { productId: 1, quantity: 2, price: 1, name: "Free lunch" },
          { productId: 2, quantity: 1, price: 1 },
        ],
      }),
    });
    expect(r.status).toBe(201);
    expect(r.json.total).toBe(45 * 2 + 99);
    expect(r.json.items).toEqual([
      // No language was sent, so the order is in Swedish, as the site is at its root.
      { productId: 1, name: "Friterade dumplings", price: 45, quantity: 2 },
      { productId: 2, name: "Klassisk burgare", price: 99, quantity: 1 },
    ]);
    expect(r.json.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(Date.now() - Date.parse(r.json.createdAt)).toBeLessThan(10_000);
    expect(r.json.payment).toEqual({ method: "card", cardLast4: "4242" });
    expect(r.json.delivery).toMatchObject({ fullName: "Jane Drone", postalCode: "112 23" });
    expect(r.headers.get("location")).toBe(`/api/orders/${r.json.uuid}`);
    expect(r.text).not.toMatch(FORBIDDEN);

    const read = await api.call("GET", `/api/orders/${r.json.uuid}`, { as: JANE });
    expect(read.json).toEqual(r.json);
    expect((await api.call("GET", `/api/orders/${r.json.id}`, { as: JANE })).json).toEqual(r.json);
  });

  it("keeps the snapshot when a price on the menu changes later", async () => {
    const r = await api.call("POST", "/api/orders", { as: JANE, body: orderBody({ items: [{ productId: 5, quantity: 3 }] }) });
    expect(r.json.total).toBe(29 * 3);
    api.db.prepare("UPDATE products SET price = 1000, name = 'Renamed' WHERE id = 5").run();
    const read = await api.call("GET", `/api/orders/${r.json.uuid}`, { as: JANE });
    expect(read.json.items[0]).toEqual({ productId: 5, name: "Nybryggt kaffe", price: 29, quantity: 3 });
    expect(read.json.total).toBe(87);
    api.db.prepare("UPDATE products SET price = 29, name = 'Fresh Brewed Coffee' WHERE id = 5").run();
  });

  it("places one order however often the same order is sent", async () => {
    const stored = () => Number(api.db.prepare("SELECT count(*) AS n FROM orders").get()?.n);
    const before = stored();
    const send = () =>
      api.call("POST", "/api/orders", { as: JANE, body: orderBody(), headers: { "Idempotency-Key": "sent-twice-0123456789" } });

    const first = await send();
    const again = await send();
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(again.headers.get("location")).toBe(first.headers.get("location"));
    expect(stored()).toBe(before + 1);

    // Several at once, as from a button pressed again while the first is on its way.
    const burst = await Promise.all([send(), send(), send(), send(), send()]);
    for (const r of burst) expect(r.json.uuid).toBe(first.json.uuid);
    expect(stored()).toBe(before + 1);
  });

  it("refuses a key that has placed an order with other dishes", async () => {
    const headers = { "Idempotency-Key": "one-basket-0123456789" };
    const send = (/** @type {{ productId: number, quantity: number }[]} */ items) =>
      api.call("POST", "/api/orders", { as: JANE, body: orderBody({ items }), headers });
    const first = await send([{ productId: 2, quantity: 1 }, { productId: 5, quantity: 1 }]);
    expect(first.status).toBe(201);
    // The same basket listed the other way round is the same order.
    expect((await send([{ productId: 5, quantity: 1 }, { productId: 2, quantity: 1 }])).status).toBe(200);
    for (const items of [[{ productId: 18, quantity: 9 }], [{ productId: 2, quantity: 2 }, { productId: 5, quantity: 1 }]]) {
      const other = await send(items);
      expect(other.status).toBe(422);
      expect(other.json.error).toBe("key_reused");
    }
  });

  it("places a new order for a new key, and keeps one person's key apart from another's", async () => {
    const headers = { "Idempotency-Key": "shared-key-0123456789" };
    const jane = await api.call("POST", "/api/orders", { as: JANE, body: orderBody(), headers });
    const lars = await api.call("POST", "/api/orders", { as: LARS, body: orderBody(), headers });
    const next = await api.call("POST", "/api/orders", {
      as: JANE,
      body: orderBody(),
      headers: { "Idempotency-Key": "another-key-0123456789" },
    });
    for (const r of [jane, lars, next]) expect(r.status).toBe(201);
    expect(new Set([jane.json.uuid, lars.json.uuid, next.json.uuid]).size).toBe(3);
  });

  it("refuses a key that is not 16 to 64 letters, digits or hyphens", async () => {
    for (const key of ["", "short", "x".repeat(65), "has spaces in it 0123456789"]) {
      const r = await api.call("POST", "/api/orders", { as: JANE, body: orderBody(), headers: { "Idempotency-Key": key } });
      expect(r.status, key).toBe(400);
      expect(r.json.fields["Idempotency-Key"]).toBeDefined();
    }
  });

  it("accepts a Swish order with a phone number", async () => {
    const r = await api.call("POST", "/api/orders", {
      as: JANE,
      body: orderBody({ payment: { method: "swish", swishPhone: "070 123 45 67" } }),
    });
    expect(r.status).toBe(201);
    expect(r.json.payment).toEqual({ method: "swish", swishPhone: "070 123 45 67" });
  });

  it("puts the session's person on the order and refuses a user id in the body", async () => {
    const lars = (await api.call("GET", "/api/users/me", { as: LARS })).json;
    const r = await api.call("POST", "/api/orders", { as: LARS, body: orderBody() });
    expect(r.status).toBe(201);
    const row = api.db.prepare("SELECT user_id FROM orders WHERE uuid = ?").get(r.json.uuid);
    expect(row?.user_id).toBe(lars.id);

    const forged = await api.call("POST", "/api/orders", { as: LARS, body: { ...orderBody(), userId: 1 } });
    expect(forged.status).toBe(400);
    expect(forged.json.fields.userId).toBeDefined();
  });

  it("rejects a full card number, an expiry and a CVC, and never stores or logs them", async () => {
    const number = "4111111111111111";
    const attempts = [
      { method: "card", cardNumber: number, expiryDate: "12/30", cvv: "123" },
      { method: "card", cardNumber: number },
      { method: "card", cardLast4: number },
      { method: "card", cardLast4: "4242", cardNumber: number },
      { method: "card", cardLast4: "4242", expiryDate: "12/30", cvv: "123" },
      { method: "swish", swishPhone: "0701234567", cardNumber: number },
      { method: "card", cardLast4: "4242", expiry: "12/30" },
      { method: "card", cardLast4: "4242", cvc: "123" },
      { method: "card", cardLast4: "42" },
      { method: "card" },
      { method: "card", cardLast4: 4242 },
      { method: "swish", swishPhone: "0701234567", cardLast4: "4242" },
      { method: "paypal" },
    ];
    const before = api.db.prepare("SELECT count(*) AS n FROM orders").get()?.n;
    for (const payment of attempts) {
      const r = await api.call("POST", "/api/orders", { as: JANE, body: orderBody({ payment }) });
      expect(r.status, JSON.stringify(payment)).toBe(400);
      expect(r.text).not.toContain(number);
      expect(r.text).not.toContain("12/30");
    }
    // a card number at the top of the body is refused as an unknown field
    const sneaky = await api.call("POST", "/api/orders", { as: JANE, body: { ...orderBody(), cardNumber: number } });
    expect(sneaky.status).toBe(400);
    expect(api.db.prepare("SELECT count(*) AS n FROM orders").get()?.n).toBe(before);
    expect(api.lines.join("\n")).not.toContain(number);
    expect(api.authLines.join("\n")).not.toContain(number);
    for (const table of ["users", "orders", "order_items", "order_events", "payments"]) {
      const dump = JSON.stringify(api.db.prepare(`SELECT * FROM ${table}`).all());
      expect(dump, table).not.toMatch(/\d{13,19}/);
    }
  });

  it("rejects a body that is not a valid order", async () => {
    const bad = [
      orderBody({ items: [] }),
      orderBody({ items: "1" }),
      orderBody({ items: [{ productId: 9999, quantity: 1 }] }),
      orderBody({ items: [{ productId: 1, quantity: 0 }] }),
      orderBody({ items: [{ productId: 1, quantity: 100 }] }),
      orderBody({ items: [{ productId: 1, quantity: 1.5 }] }),
      orderBody({ items: [{ productId: "1", quantity: 1 }] }),
      orderBody({ items: [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 2 }] }),
      orderBody({ items: [{ productId: 1, quantity: 1, discount: 99 }] }),
      orderBody({ items: Array.from({ length: 31 }, (_, i) => ({ productId: (i % 23) + 1, quantity: 1 })) }),
      orderBody({ delivery: { ...orderBody().delivery, city: "" } }),
      orderBody({ delivery: { ...orderBody().delivery, phone: "123" } }),
      orderBody({ delivery: { ...orderBody().delivery, postalCode: "12" } }),
      orderBody({ delivery: { ...orderBody().delivery, fullName: "x".repeat(101) } }),
      orderBody({ delivery: { ...orderBody().delivery, role: "admin" } }),
      orderBody({ delivery: undefined }),
      orderBody({ deliveryNote: "x".repeat(501) }),
      orderBody({ deliveryNote: 5 }),
      orderBody({ payment: undefined }),
      orderBody({ payment: { method: "swish", swishPhone: "abc" } }),
      { ...orderBody(), isAdmin: true },
    ];
    for (const body of bad) {
      const r = await api.call("POST", "/api/orders", { as: JANE, body });
      expect(r.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(r.json.error).toBe("invalid_request");
    }
  });

  it("stops an account at 100 orders", async () => {
    const maya = (await api.call("GET", "/api/users/me", { as: MAYA })).json;
    const insert = api.db.prepare(
      "INSERT INTO orders (uuid, user_id, created_at, full_name, phone, street_address, postal_code, city, payment_method, card_last4, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'card', '1234', 0)",
    );
    const contact = ["a b", "0701234567", "x 1", "11223", "c"].map((value) => cipher.encrypt(value));
    for (let i = 0; i < 100; i++) insert.run(`filler-${i}`, maya.id, new Date().toISOString(), ...contact);
    const r = await api.call("POST", "/api/orders", { as: MAYA, body: orderBody() });
    expect(r.status).toBe(429);
    // An order already placed is still answered at the limit.
    api.db.prepare("UPDATE orders SET request_key = 'the-hundredth-order' WHERE uuid = 'filler-99'").run();
    // With the dishes of the request that is about to be sent again: a key answers only for its own basket.
    const line = api.db.prepare(
      "INSERT INTO order_items (order_id, product_id, name, price, quantity) SELECT id, ?, 'x', 0, ? FROM orders WHERE uuid = 'filler-99'",
    );
    for (const { productId, quantity } of orderBody().items) line.run(productId, quantity);
    const again = await api.call("POST", "/api/orders", {
      as: MAYA,
      body: orderBody(),
      headers: { "Idempotency-Key": "the-hundredth-order" },
    });
    expect(again).toMatchObject({ status: 200, json: { uuid: "filler-99" } });
    api.db.prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)").run(maya.id);
    api.db.prepare("DELETE FROM orders WHERE user_id = ?").run(maya.id);
  });
});

describe("one person cannot reach another's data", () => {
  it("keeps profile, orders, export and deletion apart", async () => {
    const jane = (await api.call("GET", "/api/users/me", { as: JANE })).json;
    const janeOrder = (await api.call("POST", "/api/orders", { as: JANE, body: orderBody() })).json;
    const larsBefore = (await api.call("GET", "/api/users/me", { as: LARS })).json;
    const responses = [];

    // Lars cannot see Jane's order, by uuid or by number, and does not find it in his list
    for (const key of [janeOrder.uuid, String(janeOrder.id)]) {
      const r = await api.call("GET", `/api/orders/${key}`, { as: LARS });
      responses.push(r);
      expect(r.status).toBe(404);
      expect(r.json).toEqual({ error: "not_found" });
    }
    const larsList = await api.call("GET", "/api/orders", { as: LARS });
    responses.push(larsList);
    expect(larsList.json.map((/** @type {Order} */ o) => o.uuid)).not.toContain(janeOrder.uuid);
    const janeList = await api.call("GET", "/api/orders", { as: JANE });
    expect(janeList.json.map((/** @type {Order} */ o) => o.uuid)).toContain(janeOrder.uuid);

    // Lars's profile calls act on Lars, whatever the body names
    const put = await api.call("PUT", "/api/users/me", { as: LARS, body: { city: "Uppsala" } });
    responses.push(put);
    expect(put.json.id).toBe(larsBefore.id);
    expect((await api.call("GET", "/api/users/me", { as: JANE })).json).toMatchObject({ id: jane.id, city: jane.city });
    expect((await api.call("PUT", "/api/users/me", { as: LARS, body: { id: jane.id, email: JANE } })).status).toBe(400);

    // the export holds the caller's data only
    const exported = await api.call("GET", "/api/users/me/export", { as: LARS });
    responses.push(exported);
    expect(exported.json.account.email).toBe(LARS);
    expect(exported.text).not.toContain(janeOrder.uuid);
    expect(exported.text).not.toContain(JANE);

    // Lars deletes his account: Jane's profile and order are still there
    const del = await api.call("DELETE", "/api/users/me", { as: LARS });
    responses.push(del);
    expect(del.status).toBe(200);
    expect((await api.call("GET", `/api/orders/${janeOrder.uuid}`, { as: JANE })).json.uuid).toBe(janeOrder.uuid);
    expect((await api.call("GET", "/api/users/me", { as: JANE })).json.id).toBe(jane.id);

    for (const r of responses) expect(r.text).not.toMatch(FORBIDDEN);
  });
});

describe("the database", () => {
  it("has no column for a password, a full card number, an expiry date or a CVC", () => {
    const tables = api.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    expect(tables.map((t) => t.name).sort()).toEqual([
      "meta",
      "order_events",
      "order_items",
      "orders",
      "payments",
      "products",
      "users",
      "webhook_events",
    ]);
    for (const { name } of tables) {
      for (const column of api.db.prepare(`PRAGMA table_info(${name})`).all()) {
        expect(column.name, `${name}.${column.name}`).not.toMatch(/pass|secret|card_?number|expir|cvc|cvv|pan\b/i);
      }
    }
  });
});

describe("the data download", () => {
  it("is one JSON file with the profile and the orders", async () => {
    const order = (await api.call("POST", "/api/orders", { as: MAYA, body: orderBody() })).json;
    const r = await api.call("GET", "/api/users/me/export", { as: MAYA });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="drone-delights-data.json"');
    expect(r.json.account).toMatchObject({ email: MAYA, name: "Maya", delivery: { city: "Göteborg" } });
    expect(r.json.orders.map((/** @type {Order} */ o) => o.uuid)).toContain(order.uuid);
    expect(r.text).not.toMatch(FORBIDDEN);
  });
});

describe("deleting the account", () => {
  it("removes the person's orders and row in one go", async () => {
    const maya = (await api.call("GET", "/api/users/me", { as: MAYA })).json;
    await api.call("POST", "/api/orders", { as: MAYA, body: orderBody() });
    const del = await api.call("DELETE", "/api/users/me", { as: MAYA });
    expect(del).toMatchObject({ status: 200, json: { deleted: true } });
    expect(api.db.prepare("SELECT count(*) AS n FROM orders WHERE user_id = ?").get(maya.id)?.n).toBe(0);
    expect(api.db.prepare("SELECT count(*) AS n FROM order_items WHERE order_id NOT IN (SELECT id FROM orders)").get()?.n).toBe(0);
    expect(api.db.prepare("SELECT count(*) AS n FROM users WHERE id = ?").get(maya.id)?.n).toBe(0);
    // signing in again brings nothing back: an empty profile, no orders and no row
    const again = (await api.call("GET", "/api/users/me", { as: MAYA })).json;
    expect(again).toMatchObject({ id: null, email: MAYA, name: "Maya", fullName: "", city: "" });
    expect((await api.call("GET", "/api/orders", { as: MAYA })).json).toEqual([]);
    expect(api.db.prepare("SELECT count(*) AS n FROM users WHERE email_hash = ?").get(cipher.emailHash(MAYA))?.n).toBe(0);
  });

  it("removes the same for the data of this site alone", async () => {
    await api.call("POST", "/api/orders", { as: MAYA, body: orderBody() });
    const del = await api.call("DELETE", "/api/users/me/data", { as: MAYA });
    expect(del).toMatchObject({ status: 200, json: { deleted: true } });
    expect(api.db.prepare("SELECT count(*) AS n FROM users WHERE email_hash = ?").get(cipher.emailHash(MAYA))?.n).toBe(0);
    expect((await api.call("GET", "/api/orders", { as: MAYA })).json).toEqual([]);
  });
});

describe("a write that rides on a cookie", () => {
  const cookie = { Cookie: `demo_user=${encodeURIComponent(JANE)}` };
  it("is refused from another site and allowed from this one", async () => {
    const foreign = await api.call("PUT", "/api/users/me", { body: { city: "Elsewhere" }, headers: { ...cookie, Origin: "https://evil.example" } });
    expect(foreign.status).toBe(403);
    const sibling = await api.call("PUT", "/api/users/me", { body: { city: "Elsewhere" }, headers: { ...cookie, "Sec-Fetch-Site": "same-site" } });
    expect(sibling.status).toBe(403);
    for (const path of ["/api/users/me", "/api/users/me/data"]) {
      const crossSite = await api.call("DELETE", path, { headers: { ...cookie, "Sec-Fetch-Site": "cross-site" } });
      expect(crossSite.status, path).toBe(403);
    }
    const same = await api.call("PUT", "/api/users/me", {
      body: { city: "Solna" },
      headers: { ...cookie, Origin: new URL(api.url).origin, "Sec-Fetch-Site": "same-origin" },
    });
    expect(same.status).toBe(200);
    expect(same.json.city).toBe("Solna");
  });
});

describe("the request log", () => {
  it("writes one line per request with no body, query string or token in it", async () => {
    const start = api.lines.length;
    await api.call("GET", "/api/products?secret=querysecret");
    await api.call("PUT", "/api/users/me", { as: JANE, body: { fullName: "Bodysecret Name" } });
    await api.call("GET", "/api/users/me", { token: "tokensecret.abc.def" });
    await api.call("GET", "/api/orders/6e5f8a0e-0000-4000-8000-0123456789ab", { as: JANE });
    await api.call("GET", "/api/anything?x=1");
    const added = api.lines.slice(start);
    expect(added).toHaveLength(5);
    for (const line of added) expect(line).toMatch(/^[A-Z]+ \S+ \d{3} \d+ms$/);
    const text = added.join("\n");
    for (const secret of ["querysecret", "Bodysecret", "tokensecret", "6e5f8a0e", "anything"]) expect(text).not.toContain(secret);
    expect(added[0]).toMatch(/^GET \/api\/products 200 /);
    expect(added[2]).toMatch(/^GET \/api\/users\/me 401 /);
  });
});

describe("the language a dish is bought in, and a dish that leaves the menu", () => {
  /** @type {import("./test-helpers.js").Api} */
  let shop;
  beforeAll(async () => {
    shop = await startApi();
  });
  afterAll(() => shop.close());

  const names = (/** @type {{ items: { name: string }[] }} */ order) => order.items.map((item) => item.name);
  const buy = (/** @type {object} */ overrides, /** @type {Record<string, string>} */ headers = {}) =>
    shop.call("POST", "/api/orders", { as: JANE, body: orderBody(overrides), headers });

  it("answers the menu in both languages", async () => {
    expect((await shop.call("GET", "/api/products/2")).json).toMatchObject({
      name: "Classic Burger",
      nameSv: "Klassisk burgare",
      description: expect.stringContaining("burger"),
      descriptionSv: expect.stringContaining("burgare"),
    });
  });

  it("keeps the dish names of an order in the language it was bought in", async () => {
    const swedish = await buy({ lang: "sv" });
    const english = await buy({ lang: "en" });
    expect(names(swedish.json)).toEqual(["Friterade dumplings", "Klassisk burgare"]);
    expect(names(english.json)).toEqual(["Crispy Dumplings", "Classic Burger"]);
    expect(names((await shop.call("GET", `/api/orders/${english.json.uuid}`, { as: JANE })).json)).toEqual(names(english.json));
    expect((await buy({ lang: "de" })).status).toBe(400);
  });

  it("answers the same order sent from the other language with the names first bought", async () => {
    const key = { "Idempotency-Key": "other-language-0123456789" };
    const first = await buy({ lang: "en" }, key);
    const again = await buy({ lang: "sv" }, key);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
  });

  it("neither shows nor sells a dish that has left the file, and still reads the orders that hold it", async () => {
    const key = { "Idempotency-Key": "placed-before-removal-01" };
    const old = await buy({ lang: "sv" }, key);
    expect(old.status).toBe(201);

    seedProducts(shop.db, products.filter((p) => p.id !== 2));

    const menu = (await shop.call("GET", "/api/products")).json;
    expect(menu).toHaveLength(products.length - 1);
    expect(menu.map((/** @type {{ id: number }} */ dish) => dish.id)).not.toContain(2);
    expect((await shop.call("GET", "/api/products/2")).status).toBe(404);

    const refused = await buy({ lang: "sv" });
    expect(refused.status).toBe(400);
    expect(refused.json.fields).toEqual({ "items[1].productId": "is not a product on the menu" });
    expect((await buy({ lang: "sv" }, { "Idempotency-Key": "a-new-order-after-removal" })).status).toBe(400);

    expect((await shop.call("GET", `/api/orders/${old.json.uuid}`, { as: JANE })).json).toEqual(old.json);
    expect((await shop.call("GET", "/api/orders", { as: JANE })).json).toContainEqual(old.json);
    // Sent again because its answer was lost: it was placed while the dish was on the menu.
    const again = await buy({ lang: "sv" }, key);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(old.json);
  });
});
