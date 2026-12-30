// The database file: the numbered schema steps, run against a stored copy of the schema from before them, and the menu
// seed, which is written only when its content changes.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { MIGRATIONS, openDatabase, seedProducts } from "./db.js";
import { STATES } from "./orderStates.js";
import { products } from "./seed.js";
import { cipher } from "./test-helpers.js";

const storedSchema = readFileSync(new URL("./fixtures/schema-v0.sql", import.meta.url), "utf8");

/** @type {string[]} */
const dirs = [];
/** @type {DatabaseSync[]} */
const opened = [];

afterEach(() => {
  for (const db of opened.splice(0)) if (db.isOpen) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), "dd-db-"));
  dirs.push(dir);
  return join(dir, "drone-delights.db");
}

function open(/** @type {string} */ file, /** @type {import("./db.js").Step[] | undefined} */ migrations = undefined) {
  const db = openDatabase(file, cipher, migrations);
  opened.push(db);
  return db;
}

/** A database file as the earlier code left it: the stored schema, version 0, and one row in each table. */
function storedDatabase() {
  const file = tempFile();
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(storedSchema);
  db.exec(`
    INSERT INTO products (id, name, category, price, image, description) VALUES (1, 'Old Crisps', 'starter', 1, 'a.png', 'd');
    INSERT INTO users (id, clerk_id, email, created_at) VALUES (7, 'user_1', 'jane@example.com', '2026-12-12T10:00:00Z');
    INSERT INTO orders (id, uuid, user_id, created_at, full_name, phone, street_address, postal_code, city, payment_method, card_last4, total)
      VALUES (3, 'u-3', 7, '2026-12-12T10:05:00Z', 'Jane', '070', 'Street 1', '112 23', 'Stockholm', 'card', '4242', 45);
    INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (3, 1, 'Old Crisps', 45, 1);
  `);
  db.close();
  return file;
}

/** The first row a query answers with; the query must have one. */
function one(/** @type {DatabaseSync} */ db, /** @type {string} */ query, /** @type {import("node:sqlite").SQLInputValue[]} */ ...values) {
  const row = db.prepare(query).get(...values);
  if (!row) throw new Error(`no row for: ${query}`);
  return row;
}

const version = (/** @type {DatabaseSync} */ db) => one(db, "PRAGMA user_version").user_version;
const changes = (/** @type {DatabaseSync} */ db) => one(db, "SELECT total_changes() AS n").n;
const count = (/** @type {DatabaseSync} */ db, /** @type {string} */ table) => one(db, `SELECT count(*) AS n FROM ${table}`).n;
const tables = (/** @type {DatabaseSync} */ db) =>
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
const schema = (/** @type {DatabaseSync} */ db) =>
  db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name")
    .all()
    .map((r) => ({ ...r, sql: String(r.sql).replace(/\s+/g, " ") }));
const price = (/** @type {DatabaseSync} */ db, /** @type {number} */ id) => one(db, "SELECT price FROM products WHERE id = ?", id).price;

describe("schema steps", () => {
  it("brings a database with the stored schema to the current version and keeps its rows", () => {
    const db = open(storedDatabase());
    expect(version(db)).toBeGreaterThan(0);
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(cipher.decrypt(String(one(db, "SELECT email FROM users WHERE id = 7").email))).toBe("jane@example.com");
    expect(db.prepare("SELECT uuid, total FROM orders WHERE user_id = 7").get()).toMatchObject({ uuid: "u-3", total: 45 });
    for (const table of ["products", "users", "orders", "order_items"]) expect(count(db, table), table).toBe(1);
  });

  it("records an order from before the states as placed and paid, with one simulation payment", () => {
    const db = open(storedDatabase());
    expect(db.prepare("SELECT state, at FROM order_events WHERE order_id = 3 ORDER BY id").all()).toEqual([
      { state: "awaiting_payment", at: "2026-12-12T10:05:00Z" },
      { state: "paid", at: "2026-12-12T10:05:00Z" },
    ]);
    expect(db.prepare("SELECT order_id, provider, method, amount, status, reference, created_at FROM payments").all()).toEqual([
      { order_id: 3, provider: "simulation", method: "card", amount: 45, status: "succeeded", reference: null, created_at: "2026-12-12T10:05:00Z" },
    ]);
  });

  it("rebuilds the tables for payment on Stripe's page without losing rows or giving an order number twice", () => {
    const file = tempFile();
    const before = open(file, MIGRATIONS.slice(0, 5));
    before.exec(`
      INSERT INTO users (id, clerk_id, email, created_at) VALUES (7, 'user_1', 'jane@example.com', '2026-12-12T10:00:00Z');
      INSERT INTO orders (id, uuid, user_id, created_at, full_name, phone, street_address, postal_code, city, payment_method, card_last4, total, request_key)
        VALUES (3, 'u-3', 7, '2026-12-12T10:05:00Z', 'Jane', '070', 'Street 1', '112 23', 'Stockholm', 'card', '4242', 45, 'key-3'),
               (9, 'u-9', 7, '2026-12-12T10:06:00Z', 'Jane', '070', 'Street 1', '112 23', 'Stockholm', 'card', '4242', 45, NULL);
      INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (3, 1, 'Old Crisps', 45, 1);
      INSERT INTO order_events (order_id, state, at) VALUES (3, 'paid', '2026-12-12T10:05:00Z');
      INSERT INTO payments (order_id, provider, method, amount, status, created_at) VALUES (3, 'simulation', 'card', 45, 'succeeded', '2026-12-12T10:05:00Z');
      DELETE FROM orders WHERE id = 9;
    `);
    before.close();

    const db = open(file);
    expect(one(db, "SELECT uuid, request_key, card_last4 FROM orders WHERE id = 3")).toMatchObject({ uuid: "u-3", request_key: "key-3", card_last4: "4242" });
    for (const table of ["orders", "order_items", "order_events", "payments"]) expect(count(db, table), table).toBe(1);
    const next = db
      .prepare(
        `INSERT INTO orders (uuid, user_id, created_at, full_name, phone, street_address, postal_code, city, payment_method, total)
         VALUES ('u-10', 7, '2026-12-13T10:00:00Z', 'Jane', '070', 'Street 1', '112 23', 'Stockholm', 'stripe', 45)`,
      )
      .run();
    expect(Number(next.lastInsertRowid)).toBe(10);
    // The foreign keys still hold, on the rebuilt tables too.
    db.exec("DELETE FROM users");
    for (const table of ["orders", "order_items", "order_events", "payments"]) expect(count(db, table), table).toBe(0);
  });

  it("keeps the recorded states, in their order, when their table is rebuilt for a new one", () => {
    const file = storedDatabase();
    const before = open(file, MIGRATIONS.slice(0, 6));
    const events = () => "SELECT id, order_id, state, at FROM order_events ORDER BY id";
    const stored = before.prepare(events()).all();
    expect(stored).toHaveLength(2);
    before.close();
    expect(open(file).prepare(events()).all()).toEqual(stored);
  });

  it("takes every state in the table as an event, and no other", () => {
    const db = open(storedDatabase());
    const insert = db.prepare("INSERT INTO order_events (order_id, state, at) VALUES (3, ?, '2026-12-12T11:00:00Z')");
    for (const state of STATES) insert.run(state);
    expect(() => insert.run("lost")).toThrow(/CHECK/);
  });

  it("gives a new database and an upgraded one the same schema", () => {
    const fresh = open(tempFile());
    const upgraded = open(storedDatabase());
    expect(version(fresh)).toBe(MIGRATIONS.length);
    expect(schema(upgraded)).toEqual(schema(fresh));
  });

  it("runs only the steps a database has not had, in order", () => {
    const file = tempFile();
    /** @type {number[]} */
    const ran = [];
    const step = (/** @type {number} */ n) => () => {
      ran.push(n);
    };
    open(file, [step(1), step(2)]).close();
    open(file, [step(1), step(2)]).close();
    expect(ran).toEqual([1, 2]);
    const db = open(file, [step(1), step(2), step(3), step(4)]);
    expect(ran).toEqual([1, 2, 3, 4]);
    expect(version(db)).toBe(4);
  });

  it("rolls a failing step back whole and stops there, so the next start takes it up again", () => {
    const file = tempFile();
    /** @typedef {import("./db.js").Step} Step */
    const first = /** @type {Step} */ ((db) => db.exec("CREATE TABLE one (id INTEGER)"));
    const broken = /** @type {Step} */ ((db) => {
      db.exec("CREATE TABLE two (id INTEGER)");
      throw new Error("step failed");
    });
    const third = /** @type {Step} */ ((db) => db.exec("CREATE TABLE three (id INTEGER)"));
    expect(() => openDatabase(file, cipher, [first, broken, third])).toThrow("step failed");

    const left = new DatabaseSync(file);
    opened.push(left);
    expect(version(left)).toBe(1);
    expect(tables(left)).toEqual(["one"]);
    left.close();

    const db = open(file, [first, (d) => d.exec("CREATE TABLE two (id INTEGER)"), third]);
    expect(version(db)).toBe(3);
    expect(tables(db)).toEqual(["one", "three", "two"]);
  });

  it("lets a step rebuild a table without the foreign keys deleting what points at it", () => {
    const rebuild = (/** @type {DatabaseSync} */ db) => {
      const { sql } = one(db, "SELECT sql FROM sqlite_master WHERE name = 'users'");
      db.exec(String(sql).replace(/users/, "users_new"));
      db.exec("INSERT INTO users_new SELECT * FROM users; DROP TABLE users; ALTER TABLE users_new RENAME TO users;");
    };
    const db = open(storedDatabase(), [...MIGRATIONS, rebuild]);
    expect(count(db, "orders")).toBe(1);
    expect(count(db, "order_items")).toBe(1);
    expect(one(db, "PRAGMA foreign_keys").foreign_keys).toBe(1);
  });

  it("rolls back a step that leaves a row pointing at nothing", () => {
    const file = storedDatabase();
    const orphan = (/** @type {DatabaseSync} */ db) => db.exec("DELETE FROM users");
    expect(() => openDatabase(file, cipher, [...MIGRATIONS, orphan])).toThrow(/foreign key/);
    const db = open(file);
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(count(db, "users")).toBe(1);
  });

  it("refuses a database that a newer version of the code has changed", () => {
    const file = tempFile();
    const db = open(file);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    db.close();
    expect(() => openDatabase(file, cipher)).toThrow(/newer/);
  });
});

describe("menu seed", () => {
  const raised = products.map((p) => (p.id === 1 ? { ...p, price: p.price + 5 } : p));

  it("is written once, and not again while its content is the same, across restarts too", () => {
    const file = tempFile();
    const first = open(file);
    seedProducts(first, products);
    expect(count(first, "products")).toBe(products.length);
    first.close();

    const db = open(file);
    const before = changes(db);
    expect(seedProducts(db, structuredClone(products))).toBe(false);
    expect(changes(db)).toBe(before);
  });

  it("is written again when the content changes, also back to an earlier menu", () => {
    const db = open(":memory:");
    expect(seedProducts(db, products)).toBe(true);
    expect(seedProducts(db, raised)).toBe(true);
    expect(price(db, 1)).toBe(raised[0].price);
    expect(seedProducts(db, products)).toBe(true);
    expect(price(db, 1)).toBe(products[0].price);
  });

  it("is written over a menu that the earlier code left behind", () => {
    const db = open(storedDatabase());
    expect(seedProducts(db, products)).toBe(true);
    expect(price(db, 1)).toBe(products[0].price);
    expect(count(db, "products")).toBe(products.length);
  });

  it("is tried again after a write that failed", () => {
    const db = open(":memory:");
    seedProducts(db, products);
    const broken = [...raised, { ...products[0], id: 999, price: -1 }];
    expect(() => seedProducts(db, broken)).toThrow();
    expect(price(db, 1)).toBe(products[0].price);
    expect(() => seedProducts(db, broken)).toThrow();
    expect(seedProducts(db, raised)).toBe(true);
  });
});

describe("a dish that leaves the menu file", () => {
  const without = products.filter((p) => p.id !== 2);

  it("leaves the table at the next seed, and comes back with the file", () => {
    const db = open(":memory:");
    seedProducts(db, products);
    expect(seedProducts(db, without)).toBe(true);
    expect(db.prepare("SELECT id FROM products ORDER BY id").all().map((row) => row.id)).toEqual(without.map((p) => p.id));
    seedProducts(db, products);
    expect(count(db, "products")).toBe(products.length);
  });

  it("is also taken out of a database that the earlier code filled", () => {
    const file = storedDatabase();
    const before = new DatabaseSync(file);
    before.exec("INSERT INTO products (id, name, category, price, image, description) VALUES (999, 'Gone', 'main', 1, 'a.png', 'd')");
    before.close();
    const db = open(file);
    seedProducts(db, products);
    expect(count(db, "products")).toBe(products.length);
    expect(one(db, "SELECT name FROM order_items WHERE order_id = 3").name).toBe("Old Crisps");
  });
});

describe("the menu file", () => {
  it("has a Swedish name and description for every dish", () => {
    for (const dish of products) {
      expect(dish.nameSv?.trim(), dish.name).toBeTruthy();
      expect(dish.descriptionSv?.trim(), dish.name).toBeTruthy();
      expect(dish.descriptionSv, dish.name).not.toBe(dish.description);
    }
  });
});
