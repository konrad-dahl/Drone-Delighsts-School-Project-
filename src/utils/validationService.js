// File: src/utils/validationService.js

// What the forms say about a value. The rules themselves are in server/rules.js, which the API checks requests
// against too; this file puts what they find into the words of the page's language.
// Every validator takes the validation section of the dictionary for that language as `v`:
// `validateCity(value, dictionary[lang].validation)`, and answers with a message or null.

import { deliveryProblem, isCardLast4, isSwishPhone, LIMITS, noteProblem } from "../../server/rules.js";

/** @typedef {import("../i18n/dictionary").Dict["validation"]} Messages */

/**
 * @param {import("../../server/rules.js").DeliveryField} field
 * @param {string} value
 * @param {Messages} v
 * @param {{ required?: string, format?: string }} words  the field's own messages for an empty and a malformed value
 */
function deliveryMessage(field, value, v, words) {
  switch (deliveryProblem(field, value)) {
    case "characters":
      return v.hiddenCharacters;
    case "tooLong":
      return v.tooLong(LIMITS[field]);
    case "required":
      return words.required ?? null;
    case "format":
      return words.format ?? null;
    default:
      return null;
  }
}

// === Name Validators ===
export const validateFullName = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  deliveryMessage("fullName", value, v, { required: v.fullNameRequired, format: v.fullNameFormat });

// === Address Validators ===
export const validateStreetAddress = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  deliveryMessage("streetAddress", value, v, { required: v.streetRequired, format: v.streetFormat });

export const validateApartment = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  deliveryMessage("apartment", value, v, {});

export const validateCity = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  deliveryMessage("city", value, v, { required: v.cityRequired });

export const validatePostalCode = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  deliveryMessage("postalCode", value, v, { required: v.postalCodeFormat, format: v.postalCodeFormat });

// === Phone Validators ===
export const validatePhoneNumber = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  deliveryMessage("phone", value, v, { required: v.phoneFormat, format: v.phoneFormat });

// === Note ===
export const validateDeliveryNote = (/** @type {string} */ value, /** @type {Messages} */ v) => {
  const problem = noteProblem(value);
  if (problem === "characters") return v.hiddenCharacters;
  if (problem === "tooLong") return v.tooLong(LIMITS.deliveryNote);
  return null;
};

// === Payment Validators ===
// The browser asks for the last four digits of a card and nothing else. A full number, an expiry date and a CVC are
// never read, sent or stored. Both payment values are judged as they are sent: without surrounding spaces.
export const validateCardLast4 = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  isCardLast4(value.trim()) ? null : v.last4Format;

export const validateSwishPhone = (/** @type {string} */ value, /** @type {Messages} */ v) =>
  isSwishPhone(value.trim()) ? null : v.swishPhoneFormat;
