// What the browser has stored may be anything: an old shape, a half-written value, something typed into the console.
import { afterEach, describe, expect, it, vi } from "vitest";
import { addToCart, clearCart, getCart, orderKey, repriceCart, syncCart } from "./cartService";
import { dishDescription, dishName } from "./dishText";

const dish = {
  id: 1,
  name: "Asian Rice Crisps",
  nameSv: "Asiatiska riskex",
  price: 45,
  image: "a.png",
  description: "x",
  descriptionSv: "y",
  category: "starter",
};

const store = (value: string) => {
  const stored = new Map([["drone-cart", value]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, next: string) => void stored.set(key, next),
  });
  vi.stubGlobal("window", new EventTarget());
};

afterEach(() => vi.unstubAllGlobals());

const junk = [
  null,
  7,
  "pizza",
  [],
  {},
  { ...dish },
  { ...dish, quantity: "2" },
  { ...dish, quantity: 0 },
  { ...dish, quantity: 1.5 },
  { ...dish, id: "1", quantity: 1 },
  { ...dish, name: null, quantity: 1 },
  { ...dish, price: "45", quantity: 1 },
  { ...dish, image: undefined, quantity: 1 },
];

describe("a broken stored cart", () => {
  it.each(["null", "{}", "7", '"cart"', "true", "not json", JSON.stringify(junk)])("%s reads as an empty cart", (value) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    store(value);
    expect(getCart()).toEqual([]);
  });

  it("can be added to", () => {
    store("{}");
    addToCart(dish, 2);
    expect(getCart()).toEqual([{ ...dish, quantity: 2 }]);
  });

  it("takes the menu's prices of now, and leaves the quantities", () => {
    store(JSON.stringify([{ ...dish, quantity: 2 }, { ...dish, id: 2, quantity: 1 }]));
    repriceCart([{ ...dish, price: 50, category: "starter" }]);
    expect(getCart()).toEqual([
      { ...dish, price: 50, quantity: 2 },
      { ...dish, id: 2, quantity: 1 },
    ]);
  });

  it("keeps the dishes that are whole, none above what an order takes", () => {
    store(JSON.stringify([null, { ...dish, quantity: 2 }, {}, { ...dish, id: 2, quantity: 500 }]));
    expect(getCart()).toEqual([
      { ...dish, quantity: 2 },
      { ...dish, id: 2, quantity: 99 },
    ]);
  });
});

describe("a browser that refuses to write", () => {
  it("reads an empty cart and throws nowhere", () => {
    const refuse = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    vi.stubGlobal("window", new EventTarget());
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => addToCart(dish)).not.toThrow();
    expect(() => clearCart()).not.toThrow();
    expect(orderKey({ items: [], delivery: {} })).toMatch(/^[0-9a-f]{32}$/);
    expect(getCart()).toEqual([]);
  });
});

describe("a stored cart and the menu of now", () => {
  it("takes the menu's texts and price, loses the dishes that left it, and keeps the quantity", () => {
    const stored = { id: 1, name: "Asian Rice Crisps", price: 40, image: "a.png", quantity: 2 };
    store(JSON.stringify([stored, { ...dish, id: 2, quantity: 1 }]));
    expect(syncCart([dish])).toEqual({ removed: 1, repriced: 1 });
    expect(getCart()).toEqual([{ ...dish, quantity: 2 }]);
    expect(syncCart([dish])).toEqual({ removed: 0, repriced: 0 });
  });

  it("reads in the page's language, and in English while it holds no Swedish", () => {
    expect([dishName(dish, "sv"), dishDescription(dish, "sv")]).toEqual(["Asiatiska riskex", "y"]);
    expect([dishName(dish, "en"), dishDescription(dish, "en")]).toEqual(["Asian Rice Crisps", "x"]);
    const old = { ...dish, nameSv: undefined, descriptionSv: undefined } as unknown as typeof dish;
    expect([dishName(old, "sv"), dishDescription(old, "sv")]).toEqual(["Asian Rice Crisps", "x"]);
  });
});
