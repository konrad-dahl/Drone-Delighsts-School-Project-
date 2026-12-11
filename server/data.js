// Every query the API makes. A function here takes the person's id from the session and puts it in the WHERE clause,
// so no route can read or change another person's rows.
import { randomUUID } from "node:crypto";
import { transaction } from "./db.js";

export const PROFILE_FIELDS = ["fullName", "phone", "streetAddress", "apartment", "postalCode", "city"];

const COLUMN = {
  fullName: "full_name",
  phone: "phone",
  streetAddress: "street_address",
  apartment: "apartment",
  postalCode: "postal_code",
  city: "city",
};

/** One users row as the app's user. The Clerk id stays on this object and is never put in a response except the export. */
function toUser(row) {
  if (!row) return null;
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

/** What `GET /api/users/me` answers with. */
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
    payment:
      row.payment_method === "card"
        ? { method: "card", cardLast4: row.card_last4 }
        : { method: "swish", swishPhone: row.swish_phone },
  };
}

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
         delivery_note, payment_method, card_last4, swish_phone, total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertItem: db.prepare(
      "INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (?, ?, ?, ?, ?)",
    ),
    ordersOf: db.prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC"),
    itemsOf: db.prepare(
      `SELECT i.* FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.user_id = ? ORDER BY i.id`,
    ),
    orderCount: db.prepare("SELECT count(*) AS n FROM orders WHERE user_id = ?"),
    orderByUuid: db.prepare("SELECT * FROM orders WHERE user_id = ? AND uuid = ?"),
    orderById: db.prepare("SELECT * FROM orders WHERE user_id = ? AND id = ?"),
    itemsOfOrder: db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id"),
    deleteItems: db.prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)"),
    deleteOrders: db.prepare("DELETE FROM orders WHERE user_id = ?"),
    deleteUser: db.prepare("DELETE FROM users WHERE id = ?"),
  };

  function listOrders(userId) {
    const itemsByOrder = new Map();
    for (const item of sql.itemsOf.all(userId)) {
      if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
      itemsByOrder.get(item.order_id).push(item);
    }
    return sql.ordersOf.all(userId).map((row) => toOrder(row, itemsByOrder.get(row.id) ?? []));
  }

  return {
    listProducts: () => sql.products.all(),
    getProduct: (id) => sql.product.get(id) ?? null,

    // The store the Clerk kit maps a verified Clerk user onto (contract section 3).
    users: {
      findByClerkId: (clerkId) => toUser(sql.userByClerkId.get(clerkId)),
      findByEmail: (email) => toUser(sql.userByEmail.get(email)),
      clerkIdOf: (user) => user.clerkId,
      linkClerkId(user, clerkId) {
        sql.linkClerkId.run(clerkId, user.id);
        return toUser(sql.userById.get(user.id));
      },
      // The unique indexes on clerk_id and lower(email) make a racing duplicate insert throw.
      create({ clerkId, email, name }) {
        const result = sql.insertUser.run(clerkId, email, name || email.split("@")[0], new Date().toISOString());
        return toUser(sql.userById.get(result.lastInsertRowid));
      },
    },

    /** Applies the checked profile fields to one person's row. Fields that are not in `fields` keep their value. */
    updateProfile(userId, fields) {
      const keys = Object.keys(fields);
      if (keys.some((k) => !Object.hasOwn(COLUMN, k))) throw new Error("unknown profile field");
      if (keys.length > 0) {
        const assignments = keys.map((k) => `${COLUMN[k]} = ?`).join(", ");
        db.prepare(`UPDATE users SET ${assignments} WHERE id = ?`).run(...keys.map((k) => fields[k]), userId);
      }
      return toUser(sql.userById.get(userId));
    },

    orderCount: (userId) => sql.orderCount.get(userId).n,

    /**
     * Writes an order for this person. `lines` hold product ids and quantities only: the name and price come from
     * the products table here, and so does the total.
     */
    createOrder(userId, { lines, delivery, deliveryNote, payment }) {
      return transaction(db, () => {
        const priced = lines.map((line) => {
          const product = sql.product.get(line.productId);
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
        );
        for (const l of priced) {
          sql.insertItem.run(result.lastInsertRowid, l.product.id, l.product.name, l.product.price, l.quantity);
        }
        const row = sql.orderByUuid.get(userId, uuid);
        return toOrder(row, sql.itemsOfOrder.all(row.id));
      });
    },

    listOrders,

    /** One of this person's orders by its public uuid or its numeric id; another person's order is null. */
    getOrder(userId, key) {
      const row = /^\d+$/.test(key) ? sql.orderById.get(userId, Number(key)) : sql.orderByUuid.get(userId, key);
      return row ? toOrder(row, sql.itemsOfOrder.all(row.id)) : null;
    },

    /** Everything held about one person, for the download. */
    exportUser(user) {
      return {
        exportedAt: new Date().toISOString(),
        account: {
          email: user.email,
          name: user.name,
          createdAt: user.createdAt,
          signInId: user.clerkId,
          delivery: Object.fromEntries(PROFILE_FIELDS.map((f) => [f, user[f]])),
        },
        orders: listOrders(user.id),
      };
    },

    /** The person's orders and user row in one transaction. */
    deletePerson(userId) {
      transaction(db, () => {
        sql.deleteItems.run(userId);
        sql.deleteOrders.run(userId);
        sql.deleteUser.run(userId);
      });
    },
  };
}
