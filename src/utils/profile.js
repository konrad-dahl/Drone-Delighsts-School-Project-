// The delivery profile and the order body, as plain functions.

import { DELIVERY_FIELDS } from "../../server/rules.js";
import {
  validateApartment,
  validateCity,
  validateFullName,
  validatePhoneNumber,
  validatePostalCode,
  validateStreetAddress,
} from "./validationService";

/** The six delivery fields of a user (or of a form), each as text. */
export const deliveryOf = (source) =>
  Object.fromEntries(DELIVERY_FIELDS.map((field) => [field, source?.[field] ?? ""]));

/** The reasons each delivery field is not acceptable, keyed by field; an empty object means the details are complete. */
export function deliveryErrors(delivery, v) {
  const errors = {
    fullName: validateFullName(delivery.fullName, v),
    streetAddress: validateStreetAddress(delivery.streetAddress, v),
    apartment: validateApartment(delivery.apartment, v),
    city: validateCity(delivery.city, v),
    postalCode: validatePostalCode(delivery.postalCode, v),
    phone: validatePhoneNumber(delivery.phone, v),
  };
  return Object.fromEntries(Object.entries(errors).filter(([, reason]) => reason));
}

/** True when the profile holds every delivery detail an order needs. */
export const isProfileComplete = (user, v) => Object.keys(deliveryErrors(deliveryOf(user), v)).length === 0;

/**
 * The body of `POST /api/orders`. Dishes go as product id and quantity only: the server looks up the names and prices
 * and works out the total. A card goes as its last four digits and nothing else.
 */
export function orderPayload({ cart, delivery, deliveryNote, paymentMethod, cardLast4, swishPhone }) {
  return {
    items: cart.map((item) => ({ productId: item.id, quantity: item.quantity })),
    delivery: deliveryOf(delivery),
    deliveryNote,
    payment:
      paymentMethod === "card"
        ? { method: "card", cardLast4: cardLast4.trim() }
        : { method: "swish", swishPhone: swishPhone.trim() },
  };
}
