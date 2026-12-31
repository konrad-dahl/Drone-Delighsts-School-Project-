// Every query the API makes. A function a route calls takes the person's id from the session and puts it in the WHERE
// clause, so no route can read or change another person's rows. `deleteExpired` is for the retention job alone.
// Contact details are encrypted on their way into the tables and decrypted on their way out, here and nowhere else.
import { randomUUID } from "node:crypto";
import { ENCRYPTED, transaction } from "./db.js";
import { canStep, isDerived, stateAt, StepRefused, stepsAt } from "./orderStates.js";
import { DELIVERY_FIELDS } from "./rules.js";
import { SESSION_LIFETIME_S } from "./stripe.js";

/**
 * How long after its last payment page was opened an unpaid order can still be paid: as long as the page stays open,
 * less a minute, because Stripe may close it a moment before an hour has passed since the payment was written here.
 */
const PAYABLE_MS = (SESSION_LIFETIME_S - 60) * 1000;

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
/** @typedef {import("./validate.js").Payment["method"]} PaymentMethod */
/** @typedef {{ orderId: number, amount: number, reference: string }} OpenPayment  a payment that has a page at Stripe */
/**
 * What a webhook event changes. `orderUuid` is the order a refund says it was made for, when it says so.
 *
 * @typedef {{ session: string, status: "succeeded" | "failed" } | { failedRefund: string, orderUuid: string | null }} Change
 */
/**
 * @typedef {{ provider: string, method: PaymentMethod, amount: number, status: PaymentResult["status"] | "refunded",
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
 * @property {OrderEvent[]} steps  every state it has been in until then, and when
 * @property {boolean} expired  not paid, and the time to pay has run out
 */

// The rows as the tables hold them (db.js): node:sqlite cannot tell the columns of a query, so they are named here.
/** @typedef {{ full_name: string, phone: string, street_address: string, apartment: string, postal_code: string, city: string }} DeliveryColumns */
/** @typedef {DeliveryColumns & { id: number, clerk_id: string | null, email: string, name: string, created_at: string }} UserRow */
/**
 * @typedef {DeliveryColumns & { id: number, uuid: string, user_id: number, created_at: string, delivery_note: string,
 *   payment_method: PaymentMethod, card_last4: string | null, swish_phone: string | null, total: number }} OrderRow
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
 * How an order was to be paid. The column of its own method is always filled.
 *
 * @param {OrderRow} row
 * @returns {import("./validate.js").Payment}
 */
function toPayment({ payment_method: method, card_last4: cardLast4, swish_phone: swishPhone }) {
  if (method === "card") return { method, cardLast4: /** @type {string} */ (cardLast4) };
  if (method === "swish") return { method, swishPhone: /** @type {string} */ (swishPhone) };
  return { method };
}

/**
 * @param {OrderRow} row
 * @param {ItemRow[]} items
 * @param {EventRow[]} events  in the order they were written
 * @param {PaymentRow[]} payments  in the order they were written
 * @returns {Order}
 */
function toOrder(row, items, events, payments) {
  const now = new Date();
  const state = stateAt(events.at(-1), now);
  // Only an order that Stripe has said is not paid can be expired. One that still waits may have been paid already.
  const lastPage = payments.findLast((payment) => payment.provider === "stripe");
  const expired =
    state === "payment_failed" && lastPage !== undefined && now.getTime() - Date.parse(lastPage.created_at) >= PAYABLE_MS;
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
    payment: toPayment(row),
    state,
    steps: stepsAt(events, now),
    expired,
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

/**
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {import("./cipher.js").Cipher} cipher  the one the database was opened with
 */
export function createData(db, cipher) {
  const PRODUCT_COLUMNS =
    "id, name, name_sv AS nameSv, category, price, image, description, description_sv AS descriptionSv";
  const sql = {
    ping: db.prepare("SELECT 1 FROM products LIMIT 1"),
    products: db.prepare(`SELECT ${PRODUCT_COLUMNS} FROM products ORDER BY id`),
    product: db.prepare(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = ?`),
    userByClerkId: db.prepare("SELECT * FROM users WHERE clerk_id = ?"),
    userByEmail: db.prepare("SELECT * FROM users WHERE email_hash = ?"),
    userById: db.prepare("SELECT * FROM users WHERE id = ?"),
    insertUser: db.prepare("INSERT INTO users (clerk_id, email, email_hash, name, created_at) VALUES (?, ?, ?, ?, ?)"),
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
    paymentsOfOrder: db.prepare("SELECT * FROM payments WHERE order_id = ? ORDER BY id"),
    paidFor: db.prepare("SELECT payment_method, total FROM orders WHERE id = ?"),
    setPaymentStatus: db.prepare("UPDATE payments SET status = ? WHERE id = ?"),
    paymentByReference: db.prepare(
      "SELECT * FROM payments WHERE provider = 'stripe' AND reference = ? AND status <> 'refunded' ORDER BY id LIMIT 1",
    ),
    openPayment: db.prepare(
      "SELECT * FROM payments WHERE order_id = ? AND provider = 'stripe' AND status = 'pending' ORDER BY id DESC LIMIT 1",
    ),
    paidPayment: db.prepare(
      "SELECT * FROM payments WHERE order_id = ? AND provider = 'stripe' AND status = 'succeeded' ORDER BY id DESC LIMIT 1",
    ),
    openPaymentsOf: db.prepare(
      `SELECT p.* FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE o.user_id = ? AND p.provider = 'stripe' AND p.status = 'pending' ORDER BY p.id`,
    ),
    stuckPayments: db.prepare(
      "SELECT * FROM payments WHERE provider = 'stripe' AND status = 'pending' AND created_at < ? ORDER BY id",
    ),
    paymentCount: db.prepare("SELECT count(*) AS n FROM payments WHERE order_id = ? AND status = ?"),
    refundByReference: db.prepare("SELECT * FROM payments WHERE reference = ? AND status = 'refunded'"),
    refundOf: db.prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'refunded' ORDER BY id DESC LIMIT 1"),
    // For Stripe's webhook alone, which has no session: the signature is what vouches for the uuid.
    stripeOrderByUuid: db.prepare("SELECT id FROM orders WHERE uuid = ? AND payment_method = 'stripe'"),
    releaseRequestKey: db.prepare("UPDATE orders SET request_key = NULL WHERE id = ?"),
    insertWebhookEvent: db.prepare("INSERT OR IGNORE INTO webhook_events (id, type, received_at) VALUES (?, ?, ?)"),
    deleteExpiredWebhookEvents: db.prepare("DELETE FROM webhook_events WHERE received_at < ?"),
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

  /**
   * A stored row with its encrypted columns readable again.
   *
   * @param {unknown} row
   * @param {string[]} columns
   */
  const decrypted = (row, columns) => {
    if (!row) return undefined;
    const clear = { .../** @type {Record<string, unknown>} */ (row) };
    for (const column of columns) {
      const stored = clear[column];
      if (typeof stored === "string") clear[column] = cipher.decrypt(stored);
    }
    return clear;
  };

  // What the statements answer with, under the names of the columns.
  const userRow = (/** @type {unknown} */ row) => /** @type {UserRow | undefined} */ (decrypted(row, ENCRYPTED.users));
  const orderRow = (/** @type {unknown} */ row) => /** @type {OrderRow | undefined} */ (decrypted(row, ENCRYPTED.orders));
  const orderRows = (/** @type {unknown[]} */ rows) => rows.map((row) => /** @type {OrderRow} */ (orderRow(row)));
  const itemRows = (/** @type {unknown} */ rows) => /** @type {ItemRow[]} */ (rows);
  const eventRows = (/** @type {unknown} */ rows) => /** @type {EventRow[]} */ (rows);
  const paymentRows = (/** @type {unknown} */ rows) => /** @type {PaymentRow[]} */ (rows);
  const paymentRow = (/** @type {unknown} */ row) => /** @type {PaymentRow | undefined} */ (row);

  /** A row that a statement has just written or changed. */
  const storedUser = (/** @type {number} */ userId) => {
    const row = userRow(sql.userById.get(userId));
    if (!row) throw new Error("unknown user");
    return toUser(row);
  };
  const found = (/** @type {UserRow | undefined} */ row) => (row ? toUser(row) : null);
  const withItems = (/** @type {OrderRow} */ row) =>
    toOrder(
      row,
      itemRows(sql.itemsOfOrder.all(row.id)),
      eventRows(sql.eventsOfOrder.all(row.id)),
      paymentRows(sql.paymentsOfOrder.all(row.id)),
    );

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

  /**
   * One payment of an order, for its total and by its method. The caller holds the transaction.
   *
   * @param {number} orderId
   * @param {PaymentRecord["status"]} status
   * @param {string} provider
   * @param {string | null} reference
   * @param {Date} now
   */
  function writePayment(orderId, status, provider, reference, now) {
    const order = /** @type {Pick<OrderRow, "payment_method" | "total"> | undefined} */ (sql.paidFor.get(orderId));
    if (!order) throw new Error("unknown order");
    sql.insertPayment.run(orderId, provider, order.payment_method, order.total, status, reference, now.toISOString());
  }

  const stateOf = (/** @type {number} */ orderId, /** @type {Date} */ now) =>
    stateAt(eventRows(sql.eventsOfOrder.all(orderId)).at(-1), now);

  /**
   * The outcome of a payment that was waited for, by Stripe's reference. Money that arrived stays: a later message
   * cannot unsay it, and one that comes after a "failed" still marks the order paid. The caller holds the transaction.
   *
   * @param {string} reference
   * @param {"succeeded" | "failed"} status
   * @param {Date} now
   */
  function writeOutcome(reference, status, now) {
    const payment = paymentRow(sql.paymentByReference.get(reference));
    if (!payment || payment.status === "succeeded" || payment.status === status) return;
    sql.setPaymentStatus.run(status, payment.id);
    let state = stateOf(payment.order_id, now);
    if (status === "succeeded" && state === "payment_failed") {
      writeStep(payment.order_id, "awaiting_payment", now);
      state = "awaiting_payment";
    }
    if (state !== "awaiting_payment") return;
    writeStep(payment.order_id, status === "succeeded" ? "paid" : "payment_failed", now);
    // The key has done its work once the order is paid: the same cart sent again is a new order.
    if (status === "succeeded") sql.releaseRequestKey.run(payment.order_id);
  }

  /**
   * Notes that a refund did not go through, once for each refund. An order that was marked refunded on the strength of it
   * becomes refund_failed; any other stays as it is. The caller holds the transaction.
   *
   * @param {number} orderId
   * @param {string} reference  Stripe's refund
   * @param {Date} now
   * @returns {{ written: boolean, byHand: boolean }}  `byHand` when the order had been called refunded
   */
  function writeFailedRefund(orderId, reference, now) {
    // Stripe says it in more than one event, and also in its answer to the call that made the refund.
    if (sql.paymentByReference.get(reference)) return { written: false, byHand: false };
    writePayment(orderId, "failed", "stripe", reference, now);
    const refunded = paymentRow(sql.refundOf.get(orderId));
    // A refund that was found already made has no reference, so it may be this one.
    const byHand =
      refunded !== undefined &&
      (refunded.reference === reference || refunded.reference === null) &&
      stateOf(orderId, now) === "refunded";
    if (byHand) writeStep(orderId, "refund_failed", now);
    return { written: true, byHand };
  }

  const openPaymentFrom = (/** @type {PaymentRow} */ row) =>
    /** @type {OpenPayment} */ ({ orderId: row.order_id, amount: row.amount, reference: row.reference });

  const openPaymentOrNull = (/** @type {unknown} */ row) => {
    const payment = paymentRow(row);
    return payment ? openPaymentFrom(payment) : null;
  };

  const getProduct = (/** @type {number} */ id) => /** @type {Product | undefined} */ (sql.product.get(id)) ?? null;

  function listOrders(/** @type {number} */ userId) {
    const items = byOrder(itemRows(sql.itemsOf.all(userId)));
    const events = byOrder(eventRows(sql.eventsOf.all(userId)));
    const payments = byOrder(paymentRows(sql.paymentsOf.all(userId)));
    return orderRows(sql.ordersOf.all(userId)).map((row) =>
      toOrder(row, items.get(row.id) ?? [], events.get(row.id) ?? [], payments.get(row.id) ?? []),
    );
  }

  return {
    /** Reads from the database, and throws when that cannot be done. */
    ping: () => void sql.ping.get(),
    listProducts: () => /** @type {Product[]} */ (/** @type {unknown} */ (sql.products.all())),
    getProduct,

    // The store the Clerk kit maps a verified Clerk user onto (contract section 3).
    users: {
      findByClerkId: (/** @type {string} */ clerkId) => found(userRow(sql.userByClerkId.get(clerkId))),
      findByEmail: (/** @type {string} */ email) => found(userRow(sql.userByEmail.get(cipher.emailHash(email)))),
      clerkIdOf: (/** @type {Person} */ user) => user.clerkId,
      linkClerkId(/** @type {User} */ user, /** @type {string} */ clerkId) {
        sql.linkClerkId.run(clerkId, user.id);
        return storedUser(user.id);
      },
      // The unique indexes on clerk_id and email_hash make a racing duplicate insert throw.
      /** @param {{ clerkId: string | null, email: string, name: string | null }} input  a row may have no Clerk id yet */
      create({ clerkId, email, name }) {
        const result = sql.insertUser.run(
          clerkId,
          cipher.encrypt(email),
          cipher.emailHash(email),
          cipher.encrypt(displayName(name, email)),
          new Date().toISOString(),
        );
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
        const values = keys.map((k) => cipher.encrypt(/** @type {string} */ (fields[k])));
        db.prepare(`UPDATE users SET ${assignments} WHERE id = ?`).run(...values, userId);
      }
      return storedUser(userId);
    },

    orderCount: (/** @type {number} */ userId) => Number(sql.orderCount.get(userId)?.n),

    /** What these lines cost at the menu's prices now: the total an order of them would get. */
    totalOf: (/** @type {OrderRequest["lines"]} */ lines) =>
      lines.reduce((sum, line) => sum + (getProduct(line.productId)?.price ?? 0) * line.quantity, 0),

    /**
     * Writes an order for this person, awaiting payment. `lines` hold product ids and quantities only: the name and price come from
     * the products table here, and so does the total. The name is kept in the language of `lang`, Swedish unless it says
     * English, and stays as it was bought.
     *
     * @param {number} userId
     * @param {OrderRequest} order
     * @param {string | null} [requestKey]  the key the order was sent with; one person can use a key for one order
     */
    createOrder(userId, { lines, delivery, deliveryNote, payment, lang }, requestKey = null) {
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
          cipher.encrypt(delivery.fullName),
          cipher.encrypt(delivery.phone),
          cipher.encrypt(delivery.streetAddress),
          cipher.encrypt(delivery.apartment),
          cipher.encrypt(delivery.postalCode),
          cipher.encrypt(delivery.city),
          cipher.encrypt(deliveryNote),
          payment.method,
          payment.method === "card" ? payment.cardLast4 : null,
          payment.method === "swish" ? cipher.encrypt(payment.swishPhone) : null,
          total,
          requestKey,
        );
        for (const l of priced) {
          const name = lang === "en" ? l.product.name : l.product.nameSv;
          sql.insertItem.run(result.lastInsertRowid, l.product.id, name, l.product.price, l.quantity);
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
        writePayment(orderId, status, provider, reference, now);
        if (status !== "pending") writeStep(orderId, status === "succeeded" ? "paid" : "payment_failed", now);
      });
    },

    /**
     * Writes how a payment that was waited for went, on its own row, and moves the order with it.
     *
     * @param {string} reference
     * @param {"succeeded" | "failed"} status
     */
    settlePayment(reference, status, now = new Date()) {
      transaction(db, () => writeOutcome(reference, status, now));
    },

    /**
     * Notes a webhook event and makes its change, both or neither. An id that has been noted changes nothing.
     * `failedRefundOf` is the order whose refund this event says did not go through, when that was not noted before, and
     * `byHand` says the order had been called refunded.
     *
     * @param {{ id: string, type: string }} event
     * @param {Change | null} change
     * @returns {{ duplicate: boolean, failedRefundOf: number | null, byHand: boolean }}
     */
    receiveEvent({ id, type }, change, now = new Date()) {
      return transaction(db, () => {
        const nothing = { duplicate: false, failedRefundOf: null, byHand: false };
        if (Number(sql.insertWebhookEvent.run(id, type, now.toISOString()).changes) === 0) {
          return { ...nothing, duplicate: true };
        }
        if (!change) return nothing;
        if ("session" in change) {
          writeOutcome(change.session, change.status, now);
          return nothing;
        }
        // The event may come before the refund's own row is written, or the answer to the call was lost: then the refund
        // itself says which order it was for.
        const orderId =
          paymentRow(sql.refundByReference.get(change.failedRefund))?.order_id ??
          /** @type {{ id: number } | undefined} */ (sql.stripeOrderByUuid.get(change.orderUuid))?.id;
        if (orderId === undefined) return nothing;
        const { written, byHand } = writeFailedRefund(orderId, change.failedRefund, now);
        return { ...nothing, failedRefundOf: written ? orderId : null, byHand };
      });
    },

    /** Stripe's payment with this reference, or null. */
    paymentByReference: (/** @type {string} */ reference) => openPaymentOrNull(sql.paymentByReference.get(reference)),
    /** The payment of an order that waits on Stripe's page, or null. */
    openPayment: (/** @type {number} */ orderId) => openPaymentOrNull(sql.openPayment.get(orderId)),
    /** The payment through Stripe that paid an order, or null. */
    paidPayment: (/** @type {number} */ orderId) => openPaymentOrNull(sql.paidPayment.get(orderId)),
    openPaymentsOf: (/** @type {number} */ userId) => paymentRows(sql.openPaymentsOf.all(userId)).map(openPaymentFrom),
    /** The payments started before `cutoff` that still wait. */
    stuckPayments: (/** @type {string} */ cutoff) => paymentRows(sql.stuckPayments.all(cutoff)).map(openPaymentFrom),
    paymentCount: (/** @type {number} */ orderId, /** @type {PaymentRecord["status"]} */ status) =>
      Number(sql.paymentCount.get(orderId, status)?.n),

    /**
     * Cancels an unpaid order, and frees the key it was sent with: the same cart sent again is a new order.
     *
     * @param {number} orderId
     */
    cancelOrder(orderId, now = new Date()) {
      transaction(db, () => {
        writeStep(orderId, "cancelled", now);
        sql.releaseRequestKey.run(orderId);
      });
    },

    /**
     * Writes the refund of a paid order, marks the order refunded and frees its key. Writes nothing and answers false
     * when this refund has already been noted as failed: the webhook can be quicker than the answer to the call.
     *
     * @param {number} orderId
     * @param {string | null} reference  Stripe's refund
     */
    recordRefund(orderId, reference, now = new Date()) {
      return transaction(db, () => {
        if (reference !== null && sql.paymentByReference.get(reference)) return false;
        writePayment(orderId, "refunded", "stripe", reference, now);
        writeStep(orderId, "refunded", now);
        sql.releaseRequestKey.run(orderId);
        return true;
      });
    },

    /** A refund that Stripe turned down at once. The order stays paid. */
    recordFailedRefund(/** @type {number} */ orderId, /** @type {string} */ reference, now = new Date()) {
      transaction(db, () => writeFailedRefund(orderId, reference, now));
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
        // Each order with its recorded states and its payments, from which `steps` and `expired` are worked out.
        orders: (user.id === null ? [] : listOrders(user.id)).map(({ steps: _steps, expired: _expired, ...order }) => ({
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
        // Stripe's event ids name nobody; they are kept no longer than the orders they were about.
        sql.deleteExpiredWebhookEvents.run(cutoff);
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
