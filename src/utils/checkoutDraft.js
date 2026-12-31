// What a visitor has typed into the checkout before signing in. It is kept in the tab's own storage, because a sign-in
// can leave the site and come back as a new page load, and it is taken out once the signed-in checkout has it.

import { deliveryOf } from "./profile";
import { DELIVERY_FIELDS } from "../../server/rules.js";

const KEY = "drone-checkout";

/** @typedef {import("../../server/rules.js").Delivery & { deliveryNote: string, cardLast4: string, swishPhone: string }} FormData */
/** @typedef {{ form: FormData, ownSwish: boolean, method: "card" | "swish" }} Draft */

const FIELDS = /** @type {(keyof FormData)[]} */ ([...DELIVERY_FIELDS, "deliveryNote", "cardLast4", "swishPhone"]);
/** An address is one thing: half of a typed one is never filled up from a saved one. */
const ADDRESS = /** @type {const} */ (["streetAddress", "apartment", "postalCode", "city"]);

export const keepDraft = (/** @type {Draft} */ draft) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // a browser that keeps nothing: the visitor types it again
  }
};

/** @returns {Draft | null} */
export const readDraft = () => {
  try {
    const draft = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (!draft || typeof draft !== "object") return null;
    const text = (/** @type {string} */ field) => (typeof draft.form?.[field] === "string" ? draft.form[field] : "");
    return {
      form: /** @type {FormData} */ (Object.fromEntries(FIELDS.map((field) => [field, text(field)]))),
      ownSwish: draft.ownSwish === true,
      method: draft.method === "swish" ? "swish" : "card",
    };
  } catch {
    return null;
  }
};

export const forgetDraft = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing was kept
  }
};

/**
 * What the checkout's form starts with: the saved details, and over them what was typed before the sign-in.
 *
 * @param {import("./profile").DeliverySource | null} user  null for a visitor who has not signed in
 * @param {Draft | null} draft
 * @returns {FormData}
 */
export function startingForm(user, draft) {
  const form = { ...deliveryOf(user), deliveryNote: "", cardLast4: "" };
  if (draft) {
    const typed = draft.form;
    if (ADDRESS.some((field) => typed[field].trim())) for (const field of ADDRESS) form[field] = typed[field];
    if (typed.fullName.trim()) form.fullName = typed.fullName;
    if (typed.phone.trim()) form.phone = typed.phone;
    form.deliveryNote = typed.deliveryNote;
    form.cardLast4 = typed.cardLast4;
  }
  // The Swish number starts as the delivery number and follows it (checkoutPhone.js), unless one of its own was typed.
  return { ...form, swishPhone: draft?.ownSwish ? draft.form.swishPhone : form.phone };
}
