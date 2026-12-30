// The rules for what a person types. The API checks request bodies against them (validate.js) and the browser checks its
// forms against them (src/utils/validationService.js), so both accept and refuse the same values. The module runs in
// both places: it imports nothing and uses nothing of Node or the browser.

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

export const DELIVERY_FIELDS = /** @type {const} */ (["fullName", "phone", "streetAddress", "apartment", "postalCode", "city"]);

/** @typedef {typeof DELIVERY_FIELDS[number]} DeliveryField */
/** @typedef {Record<DeliveryField, string>} Delivery */

/** True when the text holds a control character. A note may keep line breaks and tabs; a name or an address may not. */
function hasControl(/** @type {string} */ text, allowBreaks = false) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (allowBreaks && (code === 9 || code === 10 || code === 13)) continue;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

// After spaces and hyphens are removed. A number with a country code (+46700111222 or 0046700111222), or a Swedish one of
// 8 to 10 digits: 0701234567, 0812345678. Swish runs on mobile numbers, so it takes the 07 ones only.
const PHONE = /^((\+|00)\d{6,15}|0[1-9]\d{6,8})$/;
const SWISH = /^((\+|00)\d{6,15}|07\d{8})$/;
const POSTAL_CODE = /^\d{3}\s?\d{2}$/;
const LAST4 = /^\d{4}$/;

const bare = (/** @type {string} */ value) => value.replace(/[\s-]/g, "");

/** What a field with a value must look like. A field that is not listed takes any text. */
const FORMATS = /** @type {Partial<Record<DeliveryField, (text: string) => boolean>>} */ ({
  postalCode: (text) => POSTAL_CODE.test(text),
  phone: (text) => PHONE.test(bare(text)),
});

/**
 * What is wrong with one delivery field, or null. The value is judged without its surrounding spaces. Every field but
 * the apartment must be filled in; `required: false` also lets another field be left empty.
 *
 * @param {DeliveryField} field
 * @param {string} value
 * @returns {"characters" | "tooLong" | "required" | "format" | null}
 */
export function deliveryProblem(field, value, { required = field !== "apartment" } = {}) {
  const text = value.trim();
  if (hasControl(text)) return "characters";
  if (text.length > LIMITS[field]) return "tooLong";
  if (text === "") return required ? "required" : null;
  return FORMATS[field]?.(text) === false ? "format" : null;
}

/**
 * What is wrong with the note to the delivery, or null.
 *
 * @param {string} note
 * @returns {"characters" | "tooLong" | null}
 */
export function noteProblem(note) {
  if (hasControl(note, true)) return "characters";
  return note.length > LIMITS.deliveryNote ? "tooLong" : null;
}

/** True for a Swish number as it is sent: a phone number no longer than the phone field. */
export const isSwishPhone = (/** @type {string} */ value) =>
  value.length <= LIMITS.phone && !hasControl(value) && SWISH.test(bare(value.trim()));

/** True for the last four digits of a card and nothing else: no spaces, no longer number. */
export const isCardLast4 = (/** @type {string} */ value) => LAST4.test(value);
