// Checks request bodies. Every function returns { ok: true, value } or { ok: false, fields }, where `fields` maps a
// field path to a short reason. A reason never repeats the value it rejects, so a rejected card number is not echoed.
// What a value must look like is in rules.js, which the browser's forms use too.
import { DELIVERY_FIELDS, deliveryProblem, isCardLast4, isSwishPhone, LIMITS, noteProblem } from "./rules.js";

/** @typedef {import("./rules.js").Delivery} Delivery */
/** @typedef {import("./rules.js").DeliveryField} DeliveryField */
/** @typedef {Record<string, string>} Fields */
/** @typedef {{ productId: number, quantity: number }} Line */
/**
 * `stripe` is paid on Stripe's page, where the customer picks card or Swish, so nothing about either comes here.
 *
 * @typedef {{ method: "card", cardLast4: string } | { method: "swish", swishPhone: string } | { method: "stripe" }} Payment
 */
/**
 * @typedef {{ lines: Line[], delivery: Delivery, deliveryNote: string, payment: Payment, lang?: "sv" | "en",
 *   expectedTotal?: number }} OrderRequest
 */
/**
 * @template T
 * @typedef {{ ok: true, value: T } | { ok: false, fields: Fields }} Checked
 */

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * @param {object} object
 * @param {readonly string[]} allowed
 * @param {string} path
 * @param {Fields} fields
 * @param {string[]} [ignored]
 */
function unknownKeys(object, allowed, path, fields, ignored = []) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key) && !ignored.includes(key)) fields[path ? `${path}.${key}` : key] = "not accepted";
  }
}

const FORMAT_REASONS = /** @type {Partial<Record<DeliveryField, string>>} */ ({
  postalCode: "is not a postal code",
  phone: "is not a phone number",
});

/**
 * One delivery field of a request: the trimmed value, or why it is refused.
 *
 * @param {DeliveryField} name
 * @param {unknown} value
 * @param {{ required?: boolean }} [options]
 * @returns {{ text: string, reason?: undefined } | { reason: string }}
 */
function checkDeliveryField(name, value, options) {
  if (typeof value !== "string") return { reason: "must be text" };
  switch (deliveryProblem(name, value, options)) {
    case "characters":
      return { reason: "has characters that are not allowed" };
    case "tooLong":
      return { reason: `is longer than ${LIMITS[name]} characters` };
    case "required":
      return { reason: "is required" };
    case "format":
      return { reason: FORMAT_REASONS[name] ?? "is not accepted" };
    default:
      return { text: value.trim() };
  }
}

/**
 * `PUT /api/users/me`: any of the six delivery fields; fields that are left out keep their value, and a field sent
 * empty is cleared.
 *
 * @param {unknown} body
 * @returns {Checked<Partial<Delivery>>}
 */
export function validateProfile(body) {
  if (!isObject(body)) return { ok: false, fields: { body: "must be a JSON object" } };
  /** @type {Fields} */
  const fields = {};
  unknownKeys(body, DELIVERY_FIELDS, "", fields);
  /** @type {Partial<Delivery>} */
  const value = {};
  for (const name of DELIVERY_FIELDS) {
    if (!Object.hasOwn(body, name)) continue;
    const checked = checkDeliveryField(name, body[name], { required: false });
    if (checked.reason !== undefined) fields[name] = checked.reason;
    else value[name] = checked.text;
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

/**
 * `POST /api/orders`. The body names products and quantities; names, prices and the total are the server's own.
 * `price`, `name` and `total` in a request are ignored. `expectedTotal`, the total the customer was shown, is never
 * charged: it is only compared with the server's. Any other field the API does not know is refused, and so is every
 * card detail except the last four digits.
 *
 * `lang` is the language the dishes are bought in, Swedish when it is left out: the order keeps their names in it.
 *
 * With `hosted`, payment happens on Stripe's page: the method is `stripe`, no card or Swish detail is taken, and `lang`
 * also says which language the pages Stripe shows and returns to are in.
 *
 * @param {unknown} body
 * @param {(id: number) => boolean} productExists
 * @param {{ hosted?: boolean }} [options]
 * @returns {Checked<OrderRequest>}
 */
export function validateOrder(body, productExists, { hosted = false } = {}) {
  if (!isObject(body)) return { ok: false, fields: { body: "must be a JSON object" } };
  /** @type {Fields} */
  const fields = {};
  const accepted = ["items", "delivery", "payment", "deliveryNote", "expectedTotal", "lang"];
  unknownKeys(body, accepted, "", fields, ["total", "totalPrice"]);
  const lang = body.lang === "en" ? "en" : "sv";
  if (Object.hasOwn(body, "lang") && body.lang !== "sv" && body.lang !== "en") fields.lang = "must be sv or en";

  let expectedTotal;
  if (Object.hasOwn(body, "expectedTotal")) {
    const shown = body.expectedTotal;
    if (typeof shown === "number" && Number.isInteger(shown) && shown >= 0) expectedTotal = shown;
    else fields.expectedTotal = "must be a whole number of kronor";
  }

  /** @type {Line[]} */
  const lines = [];
  if (!Array.isArray(body.items) || body.items.length === 0) {
    fields.items = "must list at least one dish";
  } else if (body.items.length > LIMITS.maxLines) {
    fields.items = `can hold at most ${LIMITS.maxLines} dishes`;
  } else {
    const seen = new Set();
    body.items.forEach((item, index) => {
      const path = `items[${index}]`;
      if (!isObject(item)) {
        fields[path] = "must be an object";
        return;
      }
      unknownKeys(item, ["productId", "quantity"], path, fields, ["price", "name"]);
      const { productId, quantity } = item;
      const id = typeof productId === "number" && Number.isInteger(productId) && productId >= 1 ? productId : null;
      const count =
        typeof quantity === "number" && Number.isInteger(quantity) && quantity >= 1 && quantity <= LIMITS.maxQuantity
          ? quantity
          : null;
      if (id === null) fields[`${path}.productId`] = "must be a product id";
      else if (!productExists(id)) fields[`${path}.productId`] = "is not a product on the menu";
      else if (seen.has(id)) fields[`${path}.productId`] = "is listed twice";
      else seen.add(id);
      if (count === null) {
        fields[`${path}.quantity`] = `must be a whole number from 1 to ${LIMITS.maxQuantity}`;
      }
      if (id !== null && count !== null && !fields[`${path}.productId`]) lines.push({ productId: id, quantity: count });
    });
  }

  const delivery = /** @type {Delivery} */ ({});
  if (!isObject(body.delivery)) {
    fields.delivery = "must be an object";
  } else {
    unknownKeys(body.delivery, DELIVERY_FIELDS, "delivery", fields);
    for (const name of DELIVERY_FIELDS) {
      const raw = Object.hasOwn(body.delivery, name) ? body.delivery[name] : "";
      const checked = checkDeliveryField(name, raw);
      if (checked.reason !== undefined) fields[`delivery.${name}`] = checked.reason;
      else delivery[name] = checked.text;
    }
  }

  let deliveryNote = "";
  if (Object.hasOwn(body, "deliveryNote")) {
    const note = body.deliveryNote;
    if (typeof note !== "string") fields.deliveryNote = "must be text";
    else {
      const problem = noteProblem(note);
      if (problem === "characters") fields.deliveryNote = "has characters that are not allowed";
      else if (problem === "tooLong") fields.deliveryNote = `is longer than ${LIMITS.deliveryNote} characters`;
      else deliveryNote = note.trim();
    }
  }

  /** @type {Payment | null} */
  let payment = null;
  if (!isObject(body.payment)) {
    fields.payment = "must be an object";
  } else {
    const { method } = body.payment;
    if (hosted) {
      unknownKeys(body.payment, ["method"], "payment", fields);
      if (method !== "stripe") fields["payment.method"] = "must be stripe";
      else payment = { method };
    } else if (method !== "card" && method !== "swish") {
      fields["payment.method"] = "must be card or swish";
    } else {
      unknownKeys(body.payment, method === "card" ? ["method", "cardLast4"] : ["method", "swishPhone"], "payment", fields);
      if (method === "card") {
        const { cardLast4 } = body.payment;
        if (typeof cardLast4 !== "string" || !isCardLast4(cardLast4)) {
          fields["payment.cardLast4"] = "must be exactly the last four digits of the card";
        } else {
          payment = { method, cardLast4 };
        }
      } else {
        const phone = body.payment.swishPhone;
        if (typeof phone !== "string" || !isSwishPhone(phone)) {
          fields["payment.swishPhone"] = "must be a phone number";
        } else {
          payment = { method, swishPhone: phone.trim() };
        }
      }
    }
  }

  // A request with no payment has a reason in `fields`, so the second test only tells the type checker.
  if (Object.keys(fields).length > 0 || !payment) return { ok: false, fields };
  return { ok: true, value: { lines, delivery, deliveryNote, payment, expectedTotal, lang } };
}

/**
 * The body of `POST /api/orders/:id/pay`: the language of the payment page, Swedish when it is left out.
 *
 * @param {unknown} body
 * @returns {{ ok: true, value: { lang: "sv" | "en" } } | { ok: false, fields: Fields }}
 */
export function validatePay(body) {
  if (!isObject(body)) return { ok: false, fields: { body: "must be a JSON object" } };
  /** @type {Fields} */
  const fields = {};
  unknownKeys(body, ["lang"], "", fields);
  if (Object.hasOwn(body, "lang") && body.lang !== "sv" && body.lang !== "en") fields.lang = "must be sv or en";
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: { lang: body.lang === "en" ? "en" : "sv" } };
}
