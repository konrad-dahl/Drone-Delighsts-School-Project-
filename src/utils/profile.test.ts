// The delivery profile helpers and the order body the browser sends.
import { describe, expect, it } from "vitest";
import { dictionary } from "../i18n/dictionary";
import { deliveryErrors, deliveryOf, isProfileComplete, orderPayload } from "./profile";
import { validateCardLast4 } from "./validationService";

const v = dictionary.en.validation;

const complete = {
  fullName: "Jane Drone",
  streetAddress: "Flightpath Street 42",
  apartment: "3B",
  city: "Stockholm",
  postalCode: "112 23",
  phone: "0731430121",
};

describe("delivery profile", () => {
  it("is complete with every required detail and incomplete without one", () => {
    expect(isProfileComplete(complete, v)).toBe(true);
    expect(isProfileComplete({ ...complete, apartment: "" }, v)).toBe(true);
    for (const field of ["fullName", "streetAddress", "city", "postalCode", "phone"] as const) {
      expect(isProfileComplete({ ...complete, [field]: "" }, v), field).toBe(false);
    }
    expect(isProfileComplete({}, v)).toBe(false);
    expect(isProfileComplete(null, v)).toBe(false);
  });

  it("names the fields that fail, in the language it is given", () => {
    const errors = deliveryErrors({ ...complete, postalCode: "1", phone: "12" }, dictionary.sv.validation);
    expect(Object.keys(errors).sort()).toEqual(["phone", "postalCode"]);
    expect(errors.postalCode).toBe(dictionary.sv.validation.postalCodeFormat);
  });

  it("keeps only the six delivery fields of a user", () => {
    expect(Object.keys(deliveryOf({ ...complete, id: 7, email: "a@b.c", clerkId: "user_x" })).sort()).toEqual(
      ["apartment", "city", "fullName", "phone", "postalCode", "streetAddress"],
    );
  });
});

describe("the card field", () => {
  it("takes exactly four digits", () => {
    expect(validateCardLast4("4242", v)).toBeNull();
    expect(validateCardLast4(" 4242 ", v)).toBeNull();
    for (const bad of ["", "424", "42424", "4111111111111111", "abcd", "42 42"]) {
      expect(validateCardLast4(bad, v), bad).toBe(v.last4Format);
    }
  });
});

describe("the order body", () => {
  const cart = [
    { id: 1, name: "Asian Rice Crisps", price: 45, image: "asian-crisps.png", description: "x", category: "starter", quantity: 2 },
    { id: 2, name: "Classic Burger", price: 99, image: "burger.png", description: "y", category: "main", quantity: 1 },
  ];

  it("names dishes by id and quantity, with no price, name or total", () => {
    const body = orderPayload({
      cart,
      delivery: { ...complete, cardLast4: "4111111111111111", extra: "x" },
      deliveryNote: "Ring twice",
      paymentMethod: "card",
      cardLast4: " 4242 ",
      swishPhone: "0701234567",
    });
    expect(body).toEqual({
      items: [
        { productId: 1, quantity: 2 },
        { productId: 2, quantity: 1 },
      ],
      delivery: complete,
      deliveryNote: "Ring twice",
      payment: { method: "card", cardLast4: "4242" },
    });
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/price|total|cardNumber|cvv|cvc|expiry|4111/i);
  });

  it("sends the Swish number and no card detail for a Swish order", () => {
    const body = orderPayload({
      cart,
      delivery: complete,
      deliveryNote: "",
      paymentMethod: "swish",
      cardLast4: "4242",
      swishPhone: "070 123 45 67",
    });
    expect(body.payment).toEqual({ method: "swish", swishPhone: "070 123 45 67" });
  });
});
