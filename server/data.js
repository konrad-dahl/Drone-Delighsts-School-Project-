// Every query the API makes. A function a route calls takes the person's id from the session and puts it in the WHERE
// clause, so no route can read or change another person's rows. `deleteExpired` is for the retention job alone.
import { randomUUID } from "node:crypto";
import { transaction } from "./db.js";
import { canStep, isDerived, stateAt, StepRefused } from "./orderStates.js";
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
/** @typedef {import("./orderStates.js").OrderState} OrderState */
/** @typedef {import("./orderStates.js").OrderEvent} OrderEvent */
/** @typedef {import("./payments.js").PaymentResult} PaymentResult */
/**
 * @typedef {{ provider: string, method: "card" | "swish", amount: number, status: PaymentResult["status"] | "refunded",
 *   reference: string | null, createdAt: string }} PaymentRecord
 */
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
 * @property {OrderState} state  at the time of the answer
 */

// The rows as the tables hold them (db.js): node:sqlite cannot tell the columns of a query, so they are named here.
/** @typedef {{ full_name: string, phone: string, street_address: string, apartment: string, postal_code: string, city: string }} DeliveryColumns */
/** @typedef {DeliveryColumns & { id: number, clerk_id: string | null, email: string, name: string, created_at: string }} UserRow */
/**
 * @typedef {DeliveryColumns & { id: number, uuid: string, user_id: number, created_at: string, delivery_note: string,
 *   payment_method: "card" | "swish", card_last4: string | null, swish_phone: string | null, total: number }} OrderRow
 */
/** @typedef {{ id: number, order_id: number, product_id: number, name: string, price: number, quantity: number }} ItemRow */
/** @typedef {OrderEvent & { id: number, order_id: number }} EventRow */
/** @typedef {Omit<PaymentRecord, "createdAt"> & { id: number, order_id: number, created_at: string }} PaymentRow */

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
 * @param {EventRow[]} events  in the order they were written
 * @returns {Order}
 */
function toOrder(row, items, events) {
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
    state: stateAt(events.at(-1), new Date()),
  };
}

/**
 * Rows that belong to orders, by the order they belong to, keeping their order.
 *
 * @template {{ order_id: number }} T
 * @param {T[]} rows
 */
function byOrder(rows) {
  /** @type {Map<number, T[]>} */
  const grouped = new Map();
  for (const row of rows) {
    const group = grouped.get(row.order_id);
    if (group) group.push(row);
    else grouped.set(row.order_id, [row]);
  }
  return grouped;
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
    insertEvent: db.prepare("INSERT INTO order_events (order_id, state, at) VALUES (?, ?, ?)"),
    eventsOf: db.prepare(
      `SELECT e.* FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.user_id = ? ORDER BY e.id`,
    ),
    eventsOfOrder: db.prepare("SELECT * FROM order_events WHERE order_id = ? ORDER BY id"),
    insertPayment: db.prepare(
      "INSERT INTO payments (order_id, provider, method, amount, status, reference, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ),
    paymentsOf: db.prepare(
      `SELECT p.* FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.user_id = ? ORDER BY p.id`,
    ),
    paidFor: db.prepare("SELECT payment_method, total FROM orders WHERE id = ?"),
    orderCount: db.prepare("SELECT count(*) AS n FROM orders WHERE user_id = ?"),
    orderByRequestKey: db.prepare("SELECT * FROM orders WHERE user_id = ? AND request_key = ?"),
    orderByUuid: db.prepare("SELECT * FROM orders WHERE user_id = ? AND uuid = ?"),
    orderById: db.prepare("SELECT * FROM orders WHERE user_id = ? AND id = ?"),
    itemsOfOrder: db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id"),
    deleteItems: db.prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)"),
    deleteEvents: db.prepare("DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)"),
    deletePayments: db.prepare("DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)"),
    deleteOrders: db.prepare("DELETE FROM orders WHERE user_id = ?"),
    deleteUser: db.prepare("DELETE FROM users WHERE id = ?"),
    deleteExpiredItems: db.prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE created_at < ?)"),
    deleteExpiredEvents: db.prepare("DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE created_at < ?)"),
    deleteExpiredPayments: db.prepare("DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE created_at < ?)"),
    deleteExpiredOrders: db.prepare("DELETE FROM orders WHERE created_at < ?"),
    deleteExpiredUsers: db.prepare(
      "DELETE FROM users WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM orders WHERE orders.user_id = users.id)",
    ),
  };

  // What the statements answer with, under the names of the columns.
  const userRow = (/** @type {unknown} */ row) => /** @type {UserRow | undefined} */ (row);
  const orderRow = (/** @type {unknown} */ row) => /** @type {OrderRow | undefined} */ (row);
  const itemRows = (/** @type {unknown} */ rows) => /** @type {ItemRow[]} */ (rows);
  const eventRows = (/** @type {unknown} */ rows) => /** @type {EventRow[]} */ (rows);
  const paymentRows = (/** @type {unknown} */ rows) => /** @type {PaymentRow[]} */ (rows);

  /** A row that a statement has just written or changed. */
  const storedUser = (/** @type {number} */ userId) => {
    const row = userRow(sql.userById.get(userId));
    if (!row) throw new Error("unknown user");
    return toUser(row);
  };
  const found = (/** @type {UserRow | undefined} */ row) => (row ? toUser(row) : null);
  const withItems = (/** @type {OrderRow} */ row) =>
    toOrder(row, itemRows(sql.itemsOfOrder.all(row.id)), eventRows(sql.eventsOfOrder.all(row.id)));

  /**
   * Records one step of an order, if the table allows it from the state the order is in at `now`. The caller holds the
   * transaction.
   *
   * @param {number} orderId
   * @param {OrderState} to
   * @param {Date} now
   */
  function writeStep(orderId, to, now) {
    const from = stateAt(eventRows(sql.eventsOfOrder.all(orderId)).at(-1), now);
    // A state that follows from the clock is never written, however allowed the step is.
    if (isDerived(to) || !canStep(from, to)) throw new StepRefused(from, to);
    sql.insertEvent.run(orderId, to, now.toISOString());
  }

  const getProduct = (/** @type {number} */ id) => /** @type {Product | undefined} */ (sql.product.get(id)) ?? null;

  function listOrders(/** @type {number} */ userId) {
    const items = byOrder(itemRows(sql.itemsOf.all(userId)));
    const events = byOrder(eventRows(sql.eventsOf.all(userId)));
    return /** @type {OrderRow[]} */ (/** @type {unknown} */ (sql.ordersOf.all(userId))).map((row) =>
      toOrder(row, items.get(row.id) ?? [], events.get(row.id) ?? []),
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
     * Writes an order for this person, awaiting payment. `lines` hold product ids and quantities only: the name and price come from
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
        const createdAt = new Date().toISOString();
        const result = sql.insertOrder.run(
          uuid,
          userId,
          createdAt,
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
        sql.insertEvent.run(result.lastInsertRowid, "awaiting_payment", createdAt);
        const row = orderRow(sql.orderByUuid.get(userId, uuid));
        if (!row) throw new Error("the order was not written");
        return withItems(row);
      });
    },

    listOrders,

    /**
     * Moves an order to a state that is recorded: throws StepRefused when the table does not allow the step, or when the
     * state is one that follows from the time since payment.
     *
     * @param {number} orderId
     * @param {OrderState} to
     */
    moveOrder(orderId, to, now = new Date()) {
      transaction(db, () => writeStep(orderId, to, now));
    },

    /**
     * Writes one payment of an order, for its total and by its method, and moves the order on: to paid or to
     * payment_failed. A pending payment leaves the order where it is. The payment and the step are written together or
     * not at all.
     *
     * @param {number} orderId
     * @param {PaymentResult & { provider: string }} payment
     */
    recordPayment(orderId, { provider, status, reference }, now = new Date()) {
      transaction(db, () => {
        const order = /** @type {Pick<OrderRow, "payment_method" | "total"> | undefined} */ (sql.paidFor.get(orderId));
        if (!order) throw new Error("unknown order");
        sql.insertPayment.run(orderId, provider, order.payment_method, order.total, status, reference, now.toISOString());
        if (status !== "pending") writeStep(orderId, status === "succeeded" ? "paid" : "payment_failed", now);
      });
    },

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
      const events = byOrder(user.id === null ? [] : eventRows(sql.eventsOf.all(user.id)));
      const payments = byOrder(user.id === null ? [] : paymentRows(sql.paymentsOf.all(user.id)));
      return {
        exportedAt: new Date().toISOString(),
        account: {
          email: user.email,
          name: user.name,
          createdAt: user.createdAt,
          signInId: user.clerkId,
          delivery: Object.fromEntries(DELIVERY_FIELDS.map((f) => [f, user[f]])),
        },
        // Each order with its recorded states and its payments.
        orders: (user.id === null ? [] : listOrders(user.id)).map((order) => ({
          ...order,
          events: (events.get(order.id) ?? []).map(({ state, at }) => ({ state, at })),
          payments: (payments.get(order.id) ?? []).map((p) => ({
            provider: p.provider,
            method: p.method,
            amount: p.amount,
            status: p.status,
            reference: p.reference,
            createdAt: p.created_at,
          })),
        })),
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
        sql.deleteExpiredEvents.run(cutoff);
        sql.deleteExpiredPayments.run(cutoff);
        const orders = Number(sql.deleteExpiredOrders.run(cutoff).changes);
        const users = Number(sql.deleteExpiredUsers.run(cutoff).changes);
        return { orders, users };
      });
    },

    /** The person's orders and user row in one transaction. */
    deletePerson(/** @type {number} */ userId) {
      transaction(db, () => {
        sql.deleteItems.run(userId);
        sql.deleteEvents.run(userId);
        sql.deletePayments.run(userId);
        sql.deleteOrders.run(userId);
        sql.deleteUser.run(userId);
      });
    },
  };
}
