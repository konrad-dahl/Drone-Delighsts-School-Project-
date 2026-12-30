// The retention job: what is older than 12 months goes, what is younger stays, at start and every day after.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createData } from "./data.js";
import { openDatabase, seedProducts } from "./db.js";
import { retentionCutoff, RUN_EVERY_MS, startRetention } from "./retention.js";
import { products } from "./seed.js";
import { cipher, DATA_KEY, orderBody } from "./test-helpers.js";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const OLD = "2025-06-15T11:59:59.000Z"; // a second more than 12 months before NOW
const YOUNG = "2025-06-15T12:00:01.000Z"; // a second less

afterEach(() => {
  vi.useRealTimers();
});

/** @param {string} [file] */
function database(file = ":memory:") {
  const db = openDatabase(file, cipher);
  seedProducts(db, products);
  const data = createData(db, cipher);

  /** A person whose row, and each of whose orders, was made at the given times. */
  const person = (/** @type {string} */ name, /** @type {string} */ made, /** @type {string[]} */ ...orderTimes) => {
    const user = data.users.create({ clerkId: `user_${name}`, email: `${name}@example.com`, name });
    db.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(made, user.id);
    const { items, delivery, deliveryNote, payment } = orderBody();
    for (const at of orderTimes) {
      const order = data.createOrder(user.id, {
        lines: items,
        delivery,
        deliveryNote,
        payment: /** @type {import("./validate.js").Payment} */ (payment),
      });
      data.recordPayment(order.id, { provider: "simulation", status: "succeeded", reference: null });
      db.prepare("UPDATE orders SET created_at = ? WHERE id = ?").run(at, order.id);
    }
  };

  const names = () => db.prepare("SELECT name FROM users").all().map((row) => cipher.decrypt(String(row.name))).sort();
  const orderTimes = () => db.prepare("SELECT created_at FROM orders ORDER BY created_at").all().map((row) => row.created_at);
  const count = (/** @type {"orders" | "order_items" | "order_events" | "payments"} */ table) => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);
  return { db, data, person, names, orderTimes, count };
}

describe("the cutoff", () => {
  it("is 12 months before now", () => {
    expect(retentionCutoff(NOW)).toBe("2025-06-15T12:00:00.000Z");
    expect(retentionCutoff(new Date("2028-02-29T00:00:00.000Z"))).toBe("2027-03-01T00:00:00.000Z");
  });
});

describe("the retention job", () => {
  it("deletes old orders with their dishes, and old user rows left without an order", () => {
    vi.useFakeTimers({ now: NOW });
    const { db, data, person, names, orderTimes, count } = database();
    person("gone", OLD, OLD, OLD);
    person("still-ordering", OLD, OLD, YOUNG);
    person("never-ordered-old", OLD);
    person("never-ordered-new", YOUNG);
    /** @type {string[]} */
    const lines = [];

    const stop = startRetention({ data, log: (line) => lines.push(line) });
    stop();

    expect(names()).toEqual(["never-ordered-new", "still-ordering"]);
    expect(orderTimes()).toEqual([YOUNG]);
    expect(count("order_items")).toBe(2);
    expect(count("order_events")).toBe(2);
    expect(count("payments")).toBe(1);
    expect(lines).toEqual(["retention: deleted 3 orders and 2 users"]);
    db.close();
  });

  it("deletes the ids of webhook events of the same age", () => {
    const { db, data } = database();
    data.receiveEvent({ id: "evt_old", type: "x" }, null, new Date(OLD));
    data.receiveEvent({ id: "evt_young", type: "x" }, null, new Date(YOUNG));
    data.deleteExpired(retentionCutoff(NOW));
    expect(db.prepare("SELECT id FROM webhook_events").all()).toEqual([{ id: "evt_young" }]);
    db.close();
  });

  it("runs again every day until it is stopped", () => {
    vi.useFakeTimers({ now: NOW });
    const { db, data, person, names, count } = database();
    person("regular", YOUNG, YOUNG);
    const stop = startRetention({ data, log: () => {} });
    expect(count("orders")).toBe(1);

    vi.advanceTimersByTime(RUN_EVERY_MS);
    expect(count("orders")).toBe(0);
    // The row was made at the same time as the order, so it goes in the same run.
    expect(names()).toEqual([]);

    person("late", OLD);
    stop();
    vi.advanceTimersByTime(RUN_EVERY_MS);
    expect(names()).toEqual(["late"]);
    db.close();
  });

  it("says that a run failed, and runs again the next day", () => {
    vi.useFakeTimers({ now: NOW });
    const deleteExpired = vi.fn(() => ({ orders: 0, users: 0 })).mockImplementationOnce(() => {
      throw new TypeError("locked");
    });
    /** @type {string[]} */
    const lines = [];
    const stop = startRetention({ data: { deleteExpired }, log: (line) => lines.push(line) });
    vi.advanceTimersByTime(RUN_EVERY_MS);
    stop();
    expect(lines).toEqual(["retention failed TypeError", "retention: deleted 0 orders and 0 users"]);
  });
});

describe("the API process", () => {
  it("runs the job when it starts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dd-retention-"));
    try {
      const file = join(dir, "drone-delights.db");
      const before = database(file);
      before.person("gone", "2000-01-01T00:00:00.000Z", "2000-01-01T00:00:00.000Z");
      before.db.close();

      const child = spawn(process.execPath, [fileURLToPath(new URL("./index.js", import.meta.url))], {
        env: { PATH: process.env.PATH, DATA_DIR: dir, DATA_KEY, HOST: "127.0.0.1", PORT: "0", AUTH_MODE: "clerk",
          CLERK_PUBLISHABLE_KEY: "pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      const exit = new Promise((resolve) => child.on("exit", resolve));
      let output = "";
      await new Promise((resolve, reject) => {
        for (const stream of [child.stdout, child.stderr]) {
          stream.on("data", (chunk) => {
            output += chunk;
            if (output.includes("API on ")) resolve(undefined);
          });
        }
        child.on("exit", (code) => reject(new Error(`the API stopped with ${code}: ${output}`)));
      });
      child.kill();
      await exit;

      expect(output).toContain("retention: deleted 1 orders and 1 users");
      const after = database(file);
      expect(after.names()).toEqual([]);
      expect(after.count("orders")).toBe(0);
      after.db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
