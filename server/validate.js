// Checks request bodies. Every function returns { ok: true, value } or { ok: false, fields }, where `fields` maps a
// field path to a short reason. A reason never repeats the value it rejects, so a rejected card number is not echoed.
import { PROFILE_FIELDS } from "./data.js";

/** True when the text holds a control character. A note may keep line breaks and tabs; a name or an address may not. */
function hasControl(text, allowBreaks = false) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (allowBreaks && (code === 9 || code === 10 || code === 13)) continue;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

const PHONE = /^(\+\d{6,15}|07\d{8})$/; // after spaces and hyphens are removed: +46700111222 or 0701234567
const POSTAL_CODE = /^\d{3}\s?\d{2}$/;
const LAST4 = /^\d{4}$/;

export const LIMITS = {
  fullName: 100,
  phone: 24,
  streetAddress: 120,
  apartment: 40,
  postalCode: 6,
  city: 80,
  deliveryNote: 500,
  maxLines: 30,
  maxQuantity: 99,
};

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function unknownKeys(object, allowed, path, fields, ignored = []) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key) && !ignored.includes(key)) fields[path ? `${path}.${key}` : key] = "not accepted";
  }
}

const phoneOk = (value) => PHONE.test(value.replace(/[\s-]/g, ""));

/** Rules of the six delivery fields. `required` makes an empty value an error. */
function checkDeliveryField(name, value, required) {
  if (typeof value !== "string") return "must be text";
  const text = value.trim();
  if (hasControl(text)) return "has characters that are not allowed";
  if (text.length > LIMITS[name]) return `is longer than ${LIMITS[name]} characters`;
  if (text === "") return required ? "is required" : null;
  if (name === "phone" && !phoneOk(text)) return "is not a phone number";
  if (name === "postalCode" && !POSTAL_CODE.test(text)) return "is not a postal code";
  return null;
}

/** `PUT /api/users/me`: any of the six delivery fields; fields that are left out keep their value. */
export function validateProfile(body) {
  if (!isObject(body)) return { ok: false, fields: { body: "must be a JSON object" } };
  const fields = {};
  unknownKeys(body, PROFILE_FIELDS, "", fields);
  const value = {};
  for (const name of PROFILE_FIELDS) {
    if (!Object.hasOwn(body, name)) continue;
    const problem = checkDeliveryField(name, body[name], false);
    if (problem) fields[name] = problem;
    else value[name] = body[name].trim();
  }
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

/**
 * `POST /api/orders`. The body names products and quantities; names, prices and the total are the server's own.
 * `price`, `name` and `total` in a request are ignored. Any other field the API does not know is refused, and
 * so is every card detail except the last four digits.
 */
export function validateOrder(body, productExists) {
  if (!isObject(body)) return { ok: false, fields: { body: "must be a JSON object" } };
  const fields = {};
  unknownKeys(body, ["items", "delivery", "payment", "deliveryNote"], "", fields, ["total", "totalPrice"]);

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
      if (!Number.isInteger(productId) || productId < 1) fields[`${path}.productId`] = "must be a product id";
      else if (!productExists(productId)) fields[`${path}.productId`] = "is not a product on the menu";
      else if (seen.has(productId)) fields[`${path}.productId`] = "is listed twice";
      else seen.add(productId);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.maxQuantity) {
        fields[`${path}.quantity`] = `must be a whole number from 1 to ${LIMITS.maxQuantity}`;
      }
      if (!fields[`${path}.productId`] && !fields[`${path}.quantity`]) lines.push({ productId, quantity });
    });
  }

  const delivery = {};
  if (!isObject(body.delivery)) {
    fields.delivery = "must be an object";
  } else {
    unknownKeys(body.delivery, PROFILE_FIELDS, "delivery", fields);
    for (const name of PROFILE_FIELDS) {
      const raw = Object.hasOwn(body.delivery, name) ? body.delivery[name] : "";
      const problem = checkDeliveryField(name, raw, name !== "apartment");
      if (problem) fields[`delivery.${name}`] = problem;
      else delivery[name] = raw.trim();
    }
  }

  let deliveryNote = "";
  if (Object.hasOwn(body, "deliveryNote")) {
    const note = body.deliveryNote;
    if (typeof note !== "string") fields.deliveryNote = "must be text";
    else if (hasControl(note, true)) fields.deliveryNote = "has characters that are not allowed";
    else if (note.length > LIMITS.deliveryNote) fields.deliveryNote = `is longer than ${LIMITS.deliveryNote} characters`;
    else deliveryNote = note.trim();
  }

  const payment = { method: null };
  if (!isObject(body.payment)) {
    fields.payment = "must be an object";
  } else {
    const { method } = body.payment;
    if (method !== "card" && method !== "swish") {
      fields["payment.method"] = "must be card or swish";
    } else {
      payment.method = method;
      unknownKeys(body.payment, method === "card" ? ["method", "cardLast4"] : ["method", "swishPhone"], "payment", fields);
      if (method === "card") {
        if (typeof body.payment.cardLast4 !== "string" || !LAST4.test(body.payment.cardLast4)) {
          fields["payment.cardLast4"] = "must be exactly the last four digits of the card";
        } else {
          payment.cardLast4 = body.payment.cardLast4;
        }
      } else {
        const phone = body.payment.swishPhone;
        if (typeof phone !== "string" || phone.length > LIMITS.phone || hasControl(phone) || !phoneOk(phone.trim())) {
          fields["payment.swishPhone"] = "must be a phone number";
        } else {
          payment.swishPhone = phone.trim();
        }
      }
    }
  }

  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: { lines, delivery, deliveryNote, payment } };
}
