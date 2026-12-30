// Contact details at rest: what was typed is not in the database file or its log, its owner still reads it, a database
// from before is encrypted at its first start with an encrypted copy taken first, and another key is refused. The bytes
// of the files are what is looked at, not what a query answers.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createCipher, dataKey, parseKey } from "./cipher.js";
import { createData } from "./data.js";
import { backupFile, MIGRATIONS, openDatabase } from "./db.js";
import { BACKUP_DAYS, startRetention } from "./retention.js";
import { cipher, DATA_KEY, JANE, MAYA, orderBody, startApi } from "./test-helpers.js";

const otherCipher = createCipher(parseKey(Buffer.alloc(32, 8).toString("base64")));
const restore = fileURLToPath(new URL("./restore-backup.js", import.meta.url));

/** @type {(() => unknown)[]} */
const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "dd-rest-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The values of `wanted` that can be read in any file of the folder. */
function readable(/** @type {string} */ dir, /** @type {string[]} */ wanted) {
  const bytes = Buffer.concat(readdirSync(dir).map((name) => readFileSync(join(dir, name))));
  return wanted.filter((value) => bytes.includes(Buffer.from(value)));
}

const delivery = {
  fullName: "Zelda Quillfeather",
  phone: "0739998877",
  streetAddress: "Kvarngatan Unreadable 77",
  apartment: "Lgh 9012",
  postalCode: "987 65",
  city: "Hemligstad",
};

describe("what the API writes", () => {
  const typed = [...Object.values(delivery), "Ask for Quentin at the gate", "0765554433"];

  it("is unreadable in the database file, and its owner still reads it", async () => {
    const dir = tempDir();
    const api = await startApi({ file: join(dir, "drone-delights.db") });
    cleanups.push(api.close);

    expect((await api.call("PUT", "/api/users/me", { as: JANE, body: delivery })).status).toBe(200);
    const body = orderBody({
      delivery,
      deliveryNote: "Ask for Quentin at the gate",
      payment: { method: "swish", swishPhone: "0765554433" },
    });
    const placed = await api.call("POST", "/api/orders", { as: JANE, body });
    expect(placed.status).toBe(201);

    // While the server runs, when the latest writes are still in the log, and in the demo people's rows too.
    const secrets = [...typed, JANE, MAYA, "Jane", "Maya Lindqvist", "Landningsgatan 5"];
    expect(readdirSync(dir)).toContain("drone-delights.db-wal");
    expect(readable(dir, secrets)).toEqual([]);

    const me = await api.call("GET", "/api/users/me", { as: JANE });
    expect(me.json).toMatchObject({ ...delivery, email: JANE, name: "Jane" });
    const orders = await api.call("GET", "/api/orders", { as: JANE });
    expect(orders.json[0]).toMatchObject({
      delivery,
      deliveryNote: "Ask for Quentin at the gate",
      payment: { method: "swish", swishPhone: "0765554433" },
    });
    expect((await api.call("GET", `/api/orders/${placed.json.uuid}`, { as: JANE })).json.delivery).toEqual(delivery);
    const exported = await api.call("GET", "/api/users/me/export", { as: JANE });
    expect(exported.json.account).toMatchObject({ email: JANE, delivery });
    expect(exported.json.orders[0].delivery).toEqual(delivery);
  });

  it("is encrypted anew each time, and an empty field stays empty", () => {
    expect(cipher.encrypt("Stockholm")).not.toBe(cipher.encrypt("Stockholm"));
    expect(cipher.encrypt("")).toBe("");
    expect(cipher.decrypt(cipher.encrypt("Göteborg"))).toBe("Göteborg");
  });

  it("is not read with another key, or when it has been changed", () => {
    const stored = cipher.encrypt("Flygvägen 12");
    expect(() => otherCipher.decrypt(stored)).toThrow();
    const bytes = Buffer.from(stored.slice(3), "base64");
    bytes[bytes.length - 1] ^= 1;
    expect(() => cipher.decrypt(`v1:${bytes.toString("base64")}`)).toThrow();
    expect(() => cipher.decrypt("Flygvägen 12")).toThrow(/not encrypted/);
  });

  it("is found by the e-mail address whatever its capitals, one row for each", () => {
    const db = openDatabase(":memory:", cipher);
    cleanups.push(() => db.close());
    const data = createData(db, cipher);
    const made = data.users.create({ clerkId: "user_1", email: "Zelda@Example.com", name: null });
    expect(data.users.findByEmail("zelda@example.com")).toMatchObject({ id: made.id, email: "Zelda@Example.com", name: "Zelda" });
    expect(() => data.users.create({ clerkId: "user_2", email: "ZELDA@example.com", name: null })).toThrow(/UNIQUE/);
  });
});

/**
 * A database as the code before the encryption left it: everything as typed, and one person who has since deleted their
 * data, whose bytes are still in the file.
 */
function plainDatabase() {
  const dir = tempDir();
  const file = join(dir, "drone-delights.db");
  const db = openDatabase(file, cipher, MIGRATIONS.slice(0, 8));
  db.exec(`
    INSERT INTO users (id, clerk_id, email, name, full_name, phone, street_address, apartment, postal_code, city, created_at)
      VALUES (7, 'user_1', 'Quill@Example.com', 'Quillname', 'Zelda Quillfeather', '0739998877', 'Kvarngatan Unreadable 77',
        '', '987 65', 'Hemligstad', '2026-12-12T10:00:00.000Z'),
      (8, 'user_2', 'departed@example.com', 'Departed Person', 'Departed Person', '0701112233', 'Gone Street 1', '', '11223',
        'Borta', '2026-12-12T10:00:00.000Z');
    INSERT INTO orders (id, uuid, user_id, created_at, full_name, phone, street_address, postal_code, city, delivery_note,
        payment_method, swish_phone, total)
      VALUES (3, 'u-3', 7, '2026-12-12T10:05:00.000Z', 'Zelda Quillfeather', '0739998877', 'Kvarngatan Unreadable 77',
        '987 65', 'Hemligstad', 'Ask for Quentin at the gate', 'swish', '0765554433', 45);
    DELETE FROM users WHERE id = 8;
  `);
  db.close();
  return { dir, file };
}

const inPlain = [
  "Quill@Example.com",
  "quill@example.com",
  "Quillname",
  "Zelda Quillfeather",
  "0739998877",
  "Kvarngatan Unreadable 77",
  "987 65",
  "Hemligstad",
  "Ask for Quentin at the gate",
  "0765554433",
  "departed@example.com",
  "Departed Person",
  "Gone Street 1",
];

describe("a database from before the encryption", () => {
  it("holds nothing readable after its first start, deleted rows included, and reads as before", () => {
    const { dir, file } = plainDatabase();
    expect(readable(dir, ["Zelda Quillfeather", "Gone Street 1"])).toHaveLength(2);

    const db = openDatabase(file, cipher);
    cleanups.push(() => db.close());
    expect(readable(dir, inPlain)).toEqual([]);

    const data = createData(db, cipher);
    const user = data.users.findByEmail("quill@example.com");
    expect(user).toMatchObject({ id: 7, email: "Quill@Example.com", name: "Quillname", city: "Hemligstad", apartment: "" });
    expect(data.getOrder(7, "u-3")).toMatchObject({
      delivery: { fullName: "Zelda Quillfeather", streetAddress: "Kvarngatan Unreadable 77" },
      deliveryNote: "Ask for Quentin at the gate",
      payment: { method: "swish", swishPhone: "0765554433" },
    });
  });

  it("is copied first, encrypted, and the copy can be restored with the key", () => {
    const { dir, file } = plainDatabase();
    openDatabase(file, cipher).close();
    expect(existsSync(backupFile(file))).toBe(true);
    expect(readable(dir, inPlain)).toEqual([]);

    const restored = join(tempDir(), "restored.db");
    const run = (/** @type {string} */ key) =>
      spawnSync(process.execPath, [restore, backupFile(file), restored], { env: { DATA_KEY: key }, encoding: "utf8" });
    expect(run(Buffer.alloc(32, 8).toString("base64")).status).toBe(1);
    expect(existsSync(restored)).toBe(false);
    expect(run(DATA_KEY).status).toBe(0);
    // A database that is there already is not written over.
    expect(run(DATA_KEY).status).toBe(1);

    const db = new DatabaseSync(restored);
    cleanups.push(() => db.close());
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(8);
    expect(db.prepare("SELECT email, full_name FROM users").all()).toEqual([
      { email: "Quill@Example.com", full_name: "Zelda Quillfeather" },
    ]);
    expect(db.prepare("SELECT delivery_note FROM orders").get()?.delivery_note).toBe("Ask for Quentin at the gate");
  });

  it("is left as it was when the copy cannot be written", () => {
    const { file } = plainDatabase();
    // A folder where the copy belongs.
    mkdirSync(backupFile(file));
    expect(() => openDatabase(file, cipher)).toThrow();
    const db = new DatabaseSync(file);
    cleanups.push(() => db.close());
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(8);
    expect(db.prepare("SELECT full_name FROM users").get()?.full_name).toBe("Zelda Quillfeather");
    expect(readdirSync(dirname(file)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("has no copy made of it when it holds nobody", () => {
    const file = join(tempDir(), "drone-delights.db");
    openDatabase(file, cipher, MIGRATIONS.slice(0, 8)).close();
    openDatabase(file, cipher).close();
    expect(existsSync(backupFile(file))).toBe(false);
  });

  it(`loses its copy after ${BACKUP_DAYS} days`, () => {
    const { file } = plainDatabase();
    const db = openDatabase(file, cipher);
    cleanups.push(() => db.close());
    const run = () => startRetention({ data: createData(db, cipher), backup: backupFile(file), log: () => {} })();

    run();
    expect(existsSync(backupFile(file))).toBe(true);
    const old = new Date(Date.now() - (BACKUP_DAYS * 24 * 60 * 60 * 1000 + 60_000));
    utimesSync(backupFile(file), old, old);
    run();
    expect(existsSync(backupFile(file))).toBe(false);
    // And a run with none left is no error.
    run();
  });
});

describe("the key", () => {
  it("refuses a database that was encrypted with another one, and leaves it as it is", () => {
    const file = join(tempDir(), "drone-delights.db");
    openDatabase(file, cipher).close();
    const before = readFileSync(file);
    expect(() => openDatabase(file, otherCipher)).toThrow(/not the key/);
    expect(readFileSync(file).equals(before)).toBe(true);
    openDatabase(file, cipher).close();
  });

  it("has to be set in production", () => {
    const dir = tempDir();
    expect(() => dataKey({ NODE_ENV: "production" }, dir)).toThrow(/DATA_KEY is not set/);
    expect(readdirSync(dir)).toEqual([]);
    expect(dataKey({ NODE_ENV: "production", DATA_KEY }, dir)).toEqual(Buffer.alloc(32, 7));
  });

  it("is 32 bytes in base64, and nothing else passes for one", () => {
    for (const text of ["secret", Buffer.alloc(16).toString("base64"), Buffer.alloc(32).toString("hex")]) {
      expect(() => parseKey(text), text).toThrow(/32 random bytes/);
    }
  });

  it("is made once in the data folder outside production, and used again", () => {
    const dir = tempDir();
    const first = dataKey({}, dir);
    expect(first).toHaveLength(32);
    expect(dataKey({}, dir)).toEqual(first);
    expect(readdirSync(dir)).toEqual(["data.key"]);
  });
});
