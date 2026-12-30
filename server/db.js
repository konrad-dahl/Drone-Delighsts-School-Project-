// The database: one SQLite file through Node's built-in node:sqlite, so there is no native build.
// Tables: products (seeded from server/seed/products.json), users (one row per person, keyed by Clerk id and
// e-mail, with no password column), orders and order_items (a snapshot of what was bought and at which price),
// order_events (the states an order has been recorded in), payments (one row for each payment of an order),
// webhook_events (the ids of the payment provider's messages that have been taken) and meta (what the API notes down
// about the database itself). The tables change through the numbered steps in MIGRATIONS. Names, e-mail addresses,
// delivery addresses, phone numbers and delivery notes are stored encrypted (cipher.js).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** @typedef {import("./cipher.js").Cipher} Cipher */
/** @typedef {(db: DatabaseSync, cipher: Cipher) => void} Step */

/** The columns that are stored encrypted. */
export const ENCRYPTED = {
  users: ["email", "name", "full_name", "phone", "street_address", "apartment", "postal_code", "city"],
  orders: ["full_name", "phone", "street_address", "apartment", "postal_code", "city", "delivery_note", "swish_phone"],
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,
  price       INTEGER NOT NULL CHECK (price >= 0),
  image       TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  clerk_id       TEXT UNIQUE,
  email          TEXT NOT NULL,
  name           TEXT NOT NULL DEFAULT '',
  full_name      TEXT NOT NULL DEFAULT '',
  phone          TEXT NOT NULL DEFAULT '',
  street_address TEXT NOT NULL DEFAULT '',
  apartment      TEXT NOT NULL DEFAULT '',
  postal_code    TEXT NOT NULL DEFAULT '',
  city           TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower ON users (lower(email));

CREATE TABLE IF NOT EXISTS orders (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid           TEXT NOT NULL UNIQUE,
  user_id        INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at     TEXT NOT NULL,
  full_name      TEXT NOT NULL,
  phone          TEXT NOT NULL,
  street_address TEXT NOT NULL,
  apartment      TEXT NOT NULL DEFAULT '',
  postal_code    TEXT NOT NULL,
  city           TEXT NOT NULL,
  delivery_note  TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('card', 'swish')),
  card_last4     TEXT CHECK (card_last4 IS NULL OR card_last4 GLOB '[0-9][0-9][0-9][0-9]'),
  swish_phone    TEXT,
  total          INTEGER NOT NULL CHECK (total >= 0)
);
CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  name       TEXT NOT NULL,
  price      INTEGER NOT NULL CHECK (price >= 0),
  quantity   INTEGER NOT NULL CHECK (quantity >= 1)
);
CREATE INDEX IF NOT EXISTS order_items_order ON order_items (order_id);
`;

/**
 * The shape of the database as numbered steps: PRAGMA user_version is the number of steps a file has had. A change to
 * the tables is a new step at the end of this list. A step that has shipped is never edited, moved or removed.
 *
 * @type {Step[]}
 */
export const MIGRATIONS = [
  // 1: the tables. IF NOT EXISTS, because a database from before the numbering has them already, at version 0.
  (db) => db.exec(SCHEMA),
  // 2: notes about the database itself; so far the content hash of the menu last written.
  (db) => db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)"),
  // 3: the key an order was sent with, so the same order sent again is found and not written twice. Orders without
  // one stay NULL, which the unique index never counts as equal.
  (db) =>
    db.exec(
      "ALTER TABLE orders ADD COLUMN request_key TEXT; CREATE UNIQUE INDEX orders_request_key ON orders (user_id, request_key)",
    ),
  // 4: the states an order has been recorded in (orderStates.js). An order from before this was paid as it was placed.
  (db) =>
    db.exec(`
      CREATE TABLE order_events (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
        state    TEXT NOT NULL CHECK (state IN ('awaiting_payment', 'paid', 'preparing', 'in_flight', 'delivered',
                   'cancelled', 'payment_failed', 'refunded')),
        at       TEXT NOT NULL
      );
      CREATE INDEX order_events_order ON order_events (order_id);
      INSERT INTO order_events (order_id, state, at) SELECT id, 'awaiting_payment', created_at FROM orders ORDER BY id;
      INSERT INTO order_events (order_id, state, at) SELECT id, 'paid', created_at FROM orders ORDER BY id;
    `),
  // 5: one row for each payment. An order from before this was paid by the simulation, the only provider there was.
  (db) =>
    db.exec(`
      CREATE TABLE payments (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id   INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
        provider   TEXT NOT NULL,
        method     TEXT NOT NULL CHECK (method IN ('card', 'swish')),
        amount     INTEGER NOT NULL CHECK (amount >= 0),
        status     TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
        reference  TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX payments_order ON payments (order_id);
      INSERT INTO payments (order_id, provider, method, amount, status, created_at)
        SELECT id, 'simulation', payment_method, total, 'succeeded', created_at FROM orders ORDER BY id;
    `),
  // 6: payment on Stripe's page, where the customer picks card or Swish, so an order's method may be 'stripe'. SQLite
  // cannot change a CHECK, so the two tables are rebuilt; sqlite_sequence goes along, so no order number is given out
  // twice. And the ids of the webhook events that have been taken.
  (db) =>
    db.exec(`
      CREATE TABLE orders_new (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        uuid           TEXT NOT NULL UNIQUE,
        user_id        INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        created_at     TEXT NOT NULL,
        full_name      TEXT NOT NULL,
        phone          TEXT NOT NULL,
        street_address TEXT NOT NULL,
        apartment      TEXT NOT NULL DEFAULT '',
        postal_code    TEXT NOT NULL,
        city           TEXT NOT NULL,
        delivery_note  TEXT NOT NULL DEFAULT '',
        payment_method TEXT NOT NULL CHECK (payment_method IN ('card', 'swish', 'stripe')),
        card_last4     TEXT CHECK (card_last4 IS NULL OR card_last4 GLOB '[0-9][0-9][0-9][0-9]'),
        swish_phone    TEXT,
        total          INTEGER NOT NULL CHECK (total >= 0),
        request_key    TEXT
      );
      INSERT INTO orders_new SELECT * FROM orders;
      DELETE FROM sqlite_sequence WHERE name = 'orders_new';
      INSERT INTO sqlite_sequence (name, seq) SELECT 'orders_new', seq FROM sqlite_sequence WHERE name = 'orders';
      DROP TABLE orders;
      ALTER TABLE orders_new RENAME TO orders;
      CREATE INDEX orders_user ON orders (user_id, created_at);
      CREATE UNIQUE INDEX orders_request_key ON orders (user_id, request_key);

      CREATE TABLE payments_new (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id   INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
        provider   TEXT NOT NULL,
        method     TEXT NOT NULL CHECK (method IN ('card', 'swish', 'stripe')),
        amount     INTEGER NOT NULL CHECK (amount >= 0),
        status     TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
        reference  TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO payments_new SELECT * FROM payments;
      DROP TABLE payments;
      ALTER TABLE payments_new RENAME TO payments;
      CREATE INDEX payments_order ON payments (order_id);
      CREATE INDEX payments_reference ON payments (reference);

      CREATE TABLE webhook_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, received_at TEXT NOT NULL);
    `),
  // 7: the state of an order whose refund did not go through after all. The CHECK again, so the table is rebuilt.
  (db) =>
    db.exec(`
      CREATE TABLE order_events_new (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
        state    TEXT NOT NULL CHECK (state IN ('awaiting_payment', 'paid', 'preparing', 'in_flight', 'delivered',
                   'cancelled', 'payment_failed', 'refunded', 'refund_failed')),
        at       TEXT NOT NULL
      );
      INSERT INTO order_events_new SELECT * FROM order_events;
      DROP TABLE order_events;
      ALTER TABLE order_events_new RENAME TO order_events;
      CREATE INDEX order_events_order ON order_events (order_id);
    `),
  // 8: the menu in Swedish beside the English. The seed, which runs at every start, fills the two columns.
  (db) =>
    db.exec(`
      ALTER TABLE products ADD COLUMN name_sv TEXT NOT NULL DEFAULT '';
      ALTER TABLE products ADD COLUMN description_sv TEXT NOT NULL DEFAULT '';
    `),
  // 9: the contact details are encrypted. An address can no longer be compared in the table, so a keyed hash of it
  // takes over the unique index and the lookup.
  encryptContactDetails,
];

/** The number of the step above. A database that has had fewer holds its contact details as they were typed. */
const ENCRYPTION_STEP = 9;

/** @type {Step} */
function encryptContactDetails(db, cipher) {
  db.exec("ALTER TABLE users ADD COLUMN email_hash TEXT NOT NULL DEFAULT ''; DROP INDEX users_email_lower;");
  const noteHash = db.prepare("UPDATE users SET email_hash = ? WHERE id = ?");
  for (const { id, email } of db.prepare("SELECT id, email FROM users").all()) {
    noteHash.run(cipher.emailHash(String(email)), id);
  }
  for (const [table, columns] of Object.entries(ENCRYPTED)) {
    const update = db.prepare(`UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`);
    for (const row of db.prepare(`SELECT id, ${columns.join(", ")} FROM ${table}`).all()) {
      update.run(...columns.map((c) => (row[c] === null ? null : cipher.encrypt(String(row[c])))), row.id);
    }
  }
  db.exec("CREATE UNIQUE INDEX users_email_hash ON users (email_hash)");
  const note = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)");
  note.run("key_check", cipher.check);
  // What was overwritten is still in the file's free space until it is rewritten (scrub, below).
  note.run("scrub", "due");
}

const userVersion = (/** @type {DatabaseSync} */ db) => Number(db.prepare("PRAGMA user_version").get()?.user_version);

const hasTable = (/** @type {DatabaseSync} */ db, /** @type {string} */ name) =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;

const noted = (/** @type {DatabaseSync} */ db, /** @type {string} */ key) =>
  hasTable(db, "meta") ? db.prepare("SELECT value FROM meta WHERE key = ?").get(key)?.value : undefined;

/** Where the copy of a database is put before its contact details are encrypted. */
export const backupFile = (/** @type {string} */ file) => `${file}.before-encryption.enc`;

/**
 * A copy of the whole database as it was before the encryption step, itself encrypted with the same key
 * (restore-backup.js turns it back into a database). Nothing is changed until it is on disk.
 *
 * @param {DatabaseSync} db
 * @param {string} file
 * @param {Cipher} cipher
 */
function backUp(db, file, cipher) {
  const plain = `${file}.backup.tmp`;
  const partial = `${backupFile(file)}.part`;
  rmSync(plain, { force: true });
  try {
    db.prepare("VACUUM INTO ?").run(plain);
    writeFileSync(partial, cipher.seal(readFileSync(plain)), { mode: 0o600, flush: true });
    renameSync(partial, backupFile(file));
  } finally {
    rmSync(plain, { force: true });
  }
}

/**
 * Rewrites the file and empties its log after the encryption step, so that nothing of what was there before can be
 * read in either. The note is kept until that has happened, so a start that was cut off does it at the next one.
 */
function scrub(/** @type {DatabaseSync} */ db) {
  if (noted(db, "scrub") === undefined) return;
  db.exec("VACUUM");
  if (db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get()?.busy) {
    throw new Error("the database is in use elsewhere, so it could not be rewritten after the encryption");
  }
  db.exec("DELETE FROM meta WHERE key = 'scrub'");
}

/**
 * Runs the steps the file has not had, each in one transaction together with its number.
 *
 * @param {DatabaseSync} db
 * @param {Step[]} steps
 * @param {Cipher} cipher
 */
function migrate(db, steps, cipher) {
  const version = userVersion(db);
  if (version > steps.length) {
    throw new Error(`the database is at version ${version}, newer than this code knows (${steps.length})`);
  }
  // Off while the steps run: a step that rebuilds a table drops the old one, which would otherwise delete the rows that
  // point at it. Each step is checked for references to nothing before it commits.
  db.exec("PRAGMA foreign_keys = OFF");
  for (let n = version + 1; n <= steps.length; n++) {
    transaction(db, () => {
      // Read again under the write lock: another process may have run this step in the meantime.
      if (userVersion(db) >= n) return;
      steps[n - 1](db, cipher);
      if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error(`database step ${n} breaks a foreign key`);
      db.exec(`PRAGMA user_version = ${n}`);
    });
  }
  db.exec("PRAGMA foreign_keys = ON");
}

/**
 * Opens (and creates) the database file, or an in-memory database for ":memory:", and brings it up to date. A database
 * that was encrypted with another key is refused and left as it is.
 *
 * @param {string} file
 * @param {Cipher} cipher
 */
export function openDatabase(file, cipher, migrations = MIGRATIONS) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    const check = noted(db, "key_check");
    if (check !== undefined && check !== cipher.check) {
      throw new Error("DATA_KEY is not the key this database was encrypted with");
    }
    const encrypts = userVersion(db) < ENCRYPTION_STEP && migrations.length >= ENCRYPTION_STEP;
    if (encrypts && file !== ":memory:" && hasTable(db, "users") && db.prepare("SELECT 1 FROM users").get()) {
      backUp(db, file, cipher);
    }
    migrate(db, migrations, cipher);
    scrub(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

/**
 * Runs `work` inside one transaction: it commits when `work` returns and rolls back when it throws.
 *
 * @template T
 * @param {DatabaseSync} db
 * @param {() => T} work
 * @returns {T}
 */
export function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * The product list is a file in the repository, so a price change ships with the code. It is written into the table only
 * when its content differs from what was last written, told by a hash kept in `meta`. A dish that has left the file
 * leaves the table too; the orders that hold it keep their own copy of its name and price. Returns whether it wrote.
 *
 * @param {DatabaseSync} db
 * @param {import("./seed.js").Product[]} products
 */
export function seedProducts(db, products) {
  const rows = products.map((p) => [p.id, p.name, p.nameSv, p.category, p.price, p.image, p.description, p.descriptionSv]);
  const hash = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  return transaction(db, () => {
    if (db.prepare("SELECT value FROM meta WHERE key = 'menu_hash'").get()?.value === hash) return false;
    const upsert = db.prepare(
      `INSERT INTO products (id, name, name_sv, category, price, image, description, description_sv)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, name_sv = excluded.name_sv, category = excluded.category,
         price = excluded.price, image = excluded.image, description = excluded.description,
         description_sv = excluded.description_sv`,
    );
    for (const row of rows) upsert.run(...row);
    db.prepare("DELETE FROM products WHERE id NOT IN (SELECT value FROM json_each(?))").run(
      JSON.stringify(products.map((p) => p.id)),
    );
    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('menu_hash', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    ).run(hash);
    return true;
  });
}
