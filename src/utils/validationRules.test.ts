// The browser checks its forms and the API checks its request bodies. They must give the same verdict on every value.
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateOrder, validateProfile } from "../../server/validate.js";
import { dictionary } from "../i18n/dictionary";
import { addToCart, getCart, updateQuantity } from "./cartService";
import { deliveryErrors } from "./profile";
import { validateDeliveryNote, validateSwishPhone } from "./validationService";

const v = dictionary.en.validation;

const complete = {
  fullName: "Jane Drone",
  streetAddress: "Flightpath Street 42",
  apartment: "3B",
  city: "Stockholm",
  postalCode: "112 23",
  phone: "0731430121",
};

const order = (overrides: Record<string, unknown> = {}) => ({
  items: [{ productId: 1, quantity: 1 }],
  delivery: complete,
  payment: { method: "card", cardLast4: "4242" },
  ...overrides,
});

const serverTakes = (body: unknown) => validateOrder(body, () => true).ok;

// Field, value, whether it is acceptable.
const cases: [keyof typeof complete, string, boolean][] = [
  ["fullName", "Jane Drone", true],
  ["fullName", "  Jane Drone  ", true],
  ["fullName", "Madonna", true],
  ["fullName", "Jane ", true],
  ["fullName", "", false],
  ["fullName", "Jane\tvan Drone", false],
  ["fullName", `Jane ${"x".repeat(100)}`, false],
  ["streetAddress", "Flygvägen 12", true],
  ["streetAddress", "Norrgården", true],
  ["streetAddress", "Flightpath\tStreet 42", false],
  ["streetAddress", `Street 1${"x".repeat(120)}`, false],
  ["apartment", "", true],
  ["apartment", "3\tB", false],
  ["apartment", "x".repeat(41), false],
  ["city", "Göteborg", true],
  ["city", " ", false],
  ["city", "Stock\u007fholm", false],
  ["city", "x".repeat(81), false],
  ["postalCode", "11223", true],
  ["postalCode", "112  23", false],
  ["phone", "070-123 45 67", true],
  ["phone", "+46709876543", true],
  ["phone", "08-123 456 78", true],
  ["phone", "0046701234567", true],
  ["phone", "031-12 34 56", true],
  ["phone", "123", false],
  ["phone", "abc", false],
  ["phone", "0812345", false],
  ["phone", "08123456789", false],
  ["phone", "07 - 0 - 1 - 2 - 3 - 4 - 5 - 6 - 7", false],
];

describe("the delivery details", () => {
  it.each(cases)("%s %j is judged the same by the form, the order and the profile", (field, value, ok) => {
    const delivery = { ...complete, [field]: value };
    expect(!(field in deliveryErrors(delivery, v)), "form").toBe(ok);
    expect(serverTakes(order({ delivery })), "order").toBe(ok);
    // A profile update may leave a field empty; what it does fill in follows the same rules.
    if (value.trim() !== "") expect(validateProfile({ [field]: value }).ok, "profile").toBe(ok);
  });
});

describe("the delivery note and the Swish number", () => {
  it.each([
    ["Ring twice\nthen wait\t!", true],
    ["Ring\u000btwice", false],
    ["x".repeat(501), false],
  ])("note %j", (note, ok) => {
    expect(validateDeliveryNote(note, v) === null).toBe(ok);
    expect(serverTakes(order({ deliveryNote: note }))).toBe(ok);
  });

  it.each([
    ["070-123 45 67", true],
    ["0046 70 123 45 67", true],
    // A landline: Swish runs on mobile numbers.
    ["08-123 456 78", false],
    ["abc", false],
    ["07 - 0 - 1 - 2 - 3 - 4 - 5 - 6 - 7", false],
  ])("Swish number %j", (swishPhone, ok) => {
    expect(validateSwishPhone(swishPhone, v) === null).toBe(ok);
    expect(serverTakes(order({ payment: { method: "swish", swishPhone } }))).toBe(ok);
  });
});

describe("the number of one dish in the cart", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never passes what an order takes", () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.stubGlobal("window", new EventTarget());
    const dish = { id: 1, name: "Asian Rice Crisps", nameSv: "Asiatiska riskex", price: 45, image: "a.png", description: "x", descriptionSv: "y", category: "starter" };
    const takes = () => serverTakes(order({ items: [{ productId: 1, quantity: getCart()[0].quantity }] }));

    addToCart(dish, 60);
    addToCart(dish, 60);
    expect(takes()).toBe(true);
    updateQuantity(1, 500);
    expect(takes()).toBe(true);
  });
});
