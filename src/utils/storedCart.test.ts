// What the browser has stored may be anything: an old shape, a half-written value, something typed into the console.
import { afterEach, describe, expect, it, vi } from "vitest";
import { addToCart, getCart } from "./cartService";

const dish = { id: 1, name: "Asian Rice Crisps", price: 45, image: "a.png", description: "x", category: "starter" };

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

  it("keeps the dishes that are whole, none above what an order takes", () => {
    store(JSON.stringify([null, { ...dish, quantity: 2 }, {}, { ...dish, id: 2, quantity: 500 }]));
    expect(getCart()).toEqual([
      { ...dish, quantity: 2 },
      { ...dish, id: 2, quantity: 99 },
    ]);
  });
});
