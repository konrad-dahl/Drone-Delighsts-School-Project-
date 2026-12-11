// The database: one SQLite file through Node's built-in node:sqlite, so there is no native build.
// Tables: products (seeded from server/seed/products.json), users (one row per person, keyed by Clerk id and
// e-mail, with no password column), orders and order_items (a snapshot of what was bought and at which price).
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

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

/** Opens (and creates) the database file, or an in-memory database for ":memory:". */
export function openDatabase(file) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  return db;
}

/** Runs `work` inside one transaction: it commits when `work` returns and rolls back when it throws. */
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

/** The product list is a file in the repository: every start writes it into the table, so a price change ships with the code. */
export function seedProducts(db, products) {
  const upsert = db.prepare(
    `INSERT INTO products (id, name, category, price, image, description) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET name = excluded.name, category = excluded.category, price = excluded.price,
       image = excluded.image, description = excluded.description`,
  );
  transaction(db, () => {
    for (const p of products) upsert.run(p.id, p.name, p.category, p.price, p.image, p.description);
  });
}
