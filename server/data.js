// Every query the API makes. A function a route calls takes the person's id from the session and puts it in the WHERE
// clause, so no route can read or change another person's rows. `deleteExpired` is for the retention job alone.
import { randomUUID } from "node:crypto";
import { transaction } from "./db.js";
import { DELIVERY_FIELDS } from "./rules.js";

const COLUMN = {
  fullName: "full_name",
  phone: "phone",
  streetAddress: "street_address",
  apartment: "apartment",
  postalCode: "postal_code",
  city: "city",
};

/** @typedef {import("./rules.js").Delivery} Delivery */
/** @typedef {import("./seed.js").Product} Product */
/** @typedef {import("./validate.js").OrderRequest} OrderRequest */
/** @typedef {Delivery & { id: number, clerkId: string | null, email: string, name: string, createdAt: string }} User  a row of the users table */
/** @typedef {Delivery & { id: null, clerkId: string, email: string, name: string, createdAt: null }} NewUser  signed in, with no row yet */
/** @typedef {User | NewUser} Person */
/** @typedef {Omit<Person, "clerkId" | "createdAt">} PublicUser */
/** @typedef {{ productId: number, name: string, price: number, quantity: number }} OrderItem */
/**
 * @typedef {object} Order
 * @property {number} id
 * @property {string} uuid
 * @property {string} createdAt
 * @property {OrderItem[]} items
 * @property {number} total
 * @property {Delivery} delivery
 * @property {string} deliveryNote
 * @property {import("./validate.js").Payment} payment
 */

// The rows as the tables hold them (db.js): node:sqlite cannot tell the columns of a query, so they are named here.
/** @typedef {{ full_name: string, phone: string, street_address: string, apartment: string, postal_code: string, city: string }} DeliveryColumns */
/** @typedef {DeliveryColumns & { id: number, clerk_id: string | null, email: string, name: string, created_at: string }} UserRow */
/**
 * @typedef {DeliveryColumns & { id: number, uuid: string, user_id: number, created_at: string, delivery_note: string,
 *   payment_method: "card" | "swish", card_last4: string | null, swish_phone: string | null, total: number }} OrderRow
 */
/** @typedef {{ id: number, order_id: number, product_id: number, name: string, price: number, quantity: number }} ItemRow */

/**
 * The name of a person, from the sign-in or else from the e-mail address.
 *
 * @param {string | null} name
 * @param {string} email
 */
const displayName = (name, email) => name || email.split("@")[0];

/**
 * A signed-in person before their first saved profile or order: what the sign-in says about them and empty delivery
 * details. Nothing is written.
 *
 * @param {{ clerkId: string, email: string, name: string | null }} input
 * @returns {NewUser}
 */
export function newUser({ clerkId, email, name }) {
  const delivery = /** @type {Delivery} */ (Object.fromEntries(DELIVERY_FIELDS.map((f) => [f, ""])));
  return { id: null, clerkId, email, name: displayName(name, email), ...delivery, createdAt: null };
}

/**
 * One users row as the app's user. The Clerk id stays on this object and is never put in a response except the export.
 *
 * @param {UserRow} row
 * @returns {User}
 */
function toUser(row) {
  return {
    id: row.id,
    clerkId: row.clerk_id,
    email: row.email,
    name: row.name,
    fullName: row.full_name,
    phone: row.phone,
    streetAddress: row.street_address,
    apartment: row.apartment,
    postalCode: row.postal_code,
    city: row.city,
    createdAt: row.created_at,
  };
}

/**
 * What `GET /api/users/me` answers with.
 *
 * @param {Person} user
 * @returns {PublicUser}
 */
export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    fullName: user.fullName,
    phone: user.phone,
    streetAddress: user.streetAddress,
    apartment: user.apartment,
    postalCode: user.postalCode,
    city: user.city,
  };
}

/**
 * @param {OrderRow} row
 * @param {ItemRow[]} items
 * @returns {Order}
 */
function toOrder(row, items) {
  return {
    id: row.id,
    uuid: row.uuid,
    createdAt: row.created_at,
    items: items.map((i) => ({ productId: i.product_id, name: i.name, price: i.price, quantity: i.quantity })),
    total: row.total,
    delivery: {
      fullName: row.full_name,
      phone: row.phone,
      streetAddress: row.street_address,
      apartment: row.apartment,
      postalCode: row.postal_code,
      city: row.city,
    },
    deliveryNote: row.delivery_note,
    // The column of the order's own method is always filled.
    payment:
      row.payment_method === "card"
        ? { method: "card", cardLast4: /** @type {string} */ (row.card_last4) }
        : { method: "swish", swishPhone: /** @type {string} */ (row.swish_phone) },
  };
}

/** @param {import("node:sqlite").DatabaseSync} db */
export function createData(db) {
  const sql = {
    products: db.prepare("SELECT id, name, category, price, image, description FROM products ORDER BY id"),
    product: db.prepare("SELECT id, name, category, price, image, description FROM products WHERE id = ?"),
    userByClerkId: db.prepare("SELECT * FROM users WHERE clerk_id = ?"),
    userByEmail: db.prepare("SELECT * FROM users WHERE lower(email) = lower(?)"),
    userById: db.prepare("SELECT * FROM users WHERE id = ?"),
    insertUser: db.prepare("INSERT INTO users (clerk_id, email, name, created_at) VALUES (?, ?, ?, ?)"),
    linkClerkId: db.prepare("UPDATE users SET clerk_id = ? WHERE id = ?"),
    insertOrder: db.prepare(
      `INSERT INTO orders (uuid, user_id, created_at, full_name, phone, street_address, apartment, postal_code, city,
         delivery_note, payment_method, card_last4, swish_phone, total, request_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertItem: db.prepare(
      "INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (?, ?, ?, ?, ?)",
    ),
    ordersOf: db.prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC"),
    itemsOf: db.prepare(
      `SELECT i.* FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.user_id = ? ORDER BY i.id`,
    ),
    orderCount: db.prepare("SELECT count(*) AS n FROM orders WHERE user_id = ?"),
    orderByRequestKey: db.prepare("SELECT * FROM orders WHERE user_id = ? AND request_key = ?"),
    orderByUuid: db.prepare("SELECT * FROM orders WHERE user_id = ? AND uuid = ?"),
    orderById: db.prepare("SELECT * FROM orders WHERE user_id = ? AND id = ?"),
    itemsOfOrder: db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id"),
    deleteItems: db.prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)"),
    deleteOrders: db.prepare("DELETE FROM orders WHERE user_id = ?"),
    deleteUser: db.prepare("DELETE FROM users WHERE id = ?"),
    deleteExpiredItems: db.prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE created_at < ?)"),
    deleteExpiredOrders: db.prepare("DELETE FROM orders WHERE created_at < ?"),
    deleteExpiredUsers: db.prepare(
      "DELETE FROM users WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM orders WHERE orders.user_id = users.id)",
    ),
  };

  // What the statements answer with, under the names of the columns.
  const userRow = (/** @type {unknown} */ row) => /** @type {UserRow | undefined} */ (row);
  const orderRow = (/** @type {unknown} */ row) => /** @type {OrderRow | undefined} */ (row);
  const itemRows = (/** @type {unknown} */ rows) => /** @type {ItemRow[]} */ (rows);

  /** A row that a statement has just written or changed. */
  const storedUser = (/** @type {number} */ userId) => {
    const row = userRow(sql.userById.get(userId));
    if (!row) throw new Error("unknown user");
    return toUser(row);
  };
  const found = (/** @type {UserRow | undefined} */ row) => (row ? toUser(row) : null);
  const withItems = (/** @type {OrderRow} */ row) => toOrder(row, itemRows(sql.itemsOfOrder.all(row.id)));

  const getProduct = (/** @type {number} */ id) => /** @type {Product | undefined} */ (sql.product.get(id)) ?? null;

  function listOrders(/** @type {number} */ userId) {
    /** @type {Map<number, ItemRow[]>} */
    const itemsByOrder = new Map();
    for (const item of itemRows(sql.itemsOf.all(userId))) {
      const items = itemsByOrder.get(item.order_id);
      if (items) items.push(item);
      else itemsByOrder.set(item.order_id, [item]);
    }
    return /** @type {OrderRow[]} */ (/** @type {unknown} */ (sql.ordersOf.all(userId))).map((row) =>
      toOrder(row, itemsByOrder.get(row.id) ?? []),
    );
  }

  return {
    listProducts: () => /** @type {Product[]} */ (/** @type {unknown} */ (sql.products.all())),
    getProduct,

    // The store the Clerk kit maps a verified Clerk user onto (contract section 3).
    users: {
      findByClerkId: (/** @type {string} */ clerkId) => found(userRow(sql.userByClerkId.get(clerkId))),
      findByEmail: (/** @type {string} */ email) => found(userRow(sql.userByEmail.get(email))),
      clerkIdOf: (/** @type {Person} */ user) => user.clerkId,
      linkClerkId(/** @type {User} */ user, /** @type {string} */ clerkId) {
        sql.linkClerkId.run(clerkId, user.id);
        return storedUser(user.id);
      },
      // The unique indexes on clerk_id and lower(email) make a racing duplicate insert throw.
      /** @param {{ clerkId: string | null, email: string, name: string | null }} input  a row may have no Clerk id yet */
      create({ clerkId, email, name }) {
        const result = sql.insertUser.run(clerkId, email, displayName(name, email), new Date().toISOString());
        return storedUser(Number(result.lastInsertRowid));
      },
    },

    /**
     * Applies the checked profile fields to one person's row. Fields that are not in `fields` keep their value.
     *
     * @param {number} userId
     * @param {Partial<Delivery>} fields
     */
    updateProfile(userId, fields) {
      const keys = /** @type {(keyof Delivery)[]} */ (Object.keys(fields));
      if (keys.some((k) => !Object.hasOwn(COLUMN, k))) throw new Error("unknown profile field");
      if (keys.length > 0) {
        const assignments = keys.map((k) => `${COLUMN[k]} = ?`).join(", ");
        const values = keys.map((k) => /** @type {string} */ (fields[k]));
        db.prepare(`UPDATE users SET ${assignments} WHERE id = ?`).run(...values, userId);
      }
      return storedUser(userId);
    },

    orderCount: (/** @type {number} */ userId) => Number(sql.orderCount.get(userId)?.n),

    /**
     * Writes an order for this person. `lines` hold product ids and quantities only: the name and price come from
     * the products table here, and so does the total.
     *
     * @param {number} userId
     * @param {OrderRequest} order
     * @param {string | null} [requestKey]  the key the order was sent with; one person can use a key for one order
     */
    createOrder(userId, { lines, delivery, deliveryNote, payment }, requestKey = null) {
      return transaction(db, () => {
        const priced = lines.map((line) => {
          const product = getProduct(line.productId);
          if (!product) throw new Error("unknown product");
          return { product, quantity: line.quantity };
        });
        const total = priced.reduce((sum, l) => sum + l.product.price * l.quantity, 0);
        const uuid = randomUUID();
        const result = sql.insertOrder.run(
          uuid,
          userId,
          new Date().toISOString(),
          delivery.fullName,
          delivery.phone,
          delivery.streetAddress,
          delivery.apartment,
          delivery.postalCode,
          delivery.city,
          deliveryNote,
          payment.method,
          payment.method === "card" ? payment.cardLast4 : null,
          payment.method === "swish" ? payment.swishPhone : null,
          total,
          requestKey,
        );
        for (const l of priced) {
          sql.insertItem.run(result.lastInsertRowid, l.product.id, l.product.name, l.product.price, l.quantity);
        }
        const row = orderRow(sql.orderByUuid.get(userId, uuid));
        if (!row) throw new Error("the order was not written");
        return withItems(row);
      });
    },

    listOrders,

    /** The order this person has already placed with this key, or null. */
    orderByRequestKey(/** @type {number} */ userId, /** @type {string} */ requestKey) {
      const row = orderRow(sql.orderByRequestKey.get(userId, requestKey));
      return row ? withItems(row) : null;
    },

    /** One of this person's orders by its public uuid or its numeric id; another person's order is null. */
    getOrder(/** @type {number} */ userId, /** @type {string} */ key) {
      const row = orderRow(/^\d+$/.test(key) ? sql.orderById.get(userId, Number(key)) : sql.orderByUuid.get(userId, key));
      return row ? withItems(row) : null;
    },

    /** Everything held about one person, for the download. */
    exportUser(/** @type {Person} */ user) {
      return {
        exportedAt: new Date().toISOString(),
        account: {
          email: user.email,
          name: user.name,
          createdAt: user.createdAt,
          signInId: user.clerkId,
          delivery: Object.fromEntries(DELIVERY_FIELDS.map((f) => [f, user[f]])),
        },
        orders: user.id === null ? [] : listOrders(user.id),
      };
    },

    /**
     * Deletes every order made before `cutoff`, and then every user row made before it that has no order left, in one
     * transaction.
     *
     * @param {string} cutoff  an ISO time, the form the created_at columns hold
     * @returns {{ orders: number, users: number }}  how many of each were deleted
     */
    deleteExpired(cutoff) {
      return transaction(db, () => {
        sql.deleteExpiredItems.run(cutoff);
        const orders = Number(sql.deleteExpiredOrders.run(cutoff).changes);
        const users = Number(sql.deleteExpiredUsers.run(cutoff).changes);
        return { orders, users };
      });
    },

    /** The person's orders and user row in one transaction. */
    deletePerson(/** @type {number} */ userId) {
      transaction(db, () => {
        sql.deleteItems.run(userId);
        sql.deleteOrders.run(userId);
        sql.deleteUser.run(userId);
      });
    },
  };
}
