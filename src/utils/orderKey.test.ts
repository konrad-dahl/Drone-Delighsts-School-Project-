// The key an order is sent with: one per order, until the cart is cleared.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addToCart, clearCart, clearPaidCart, forgetPayment, getCart, orderKey, rememberOrder } from "./cartService";

const order = { items: [{ productId: 1, quantity: 2 }], delivery: { city: "Stockholm" } };

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  vi.stubGlobal("window", new EventTarget());
});

describe("orderKey", () => {
  it("is the same for the same order, spaces around a value aside", () => {
    const key = orderKey(order);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(orderKey(order)).toBe(key);
    expect(orderKey({ ...order, delivery: { city: " Stockholm " } })).toBe(key);
  });

  it("is new for a changed order and after the cart is cleared", () => {
    const key = orderKey(order);
    const changed = orderKey({ ...order, items: [{ productId: 1, quantity: 3 }] });
    expect(changed).not.toBe(key);
    clearCart();
    expect(orderKey({ ...order, items: [{ productId: 1, quantity: 3 }] })).not.toBe(changed);
  });

  it("is the same when only the note or the payment details differ, as after a lost answer and a reload", () => {
    const first = { ...order, deliveryNote: "Ring twice", payment: { method: "card", cardLast4: "4242" } };
    const again = { ...order, deliveryNote: "", payment: { method: "card", cardLast4: "1111" } };
    expect(orderKey(again)).toBe(orderKey(first));
  });

  it("is new for a changed note once the order was answered and waits to be paid", () => {
    const key = orderKey({ ...order, deliveryNote: "Ring twice" });
    rememberOrder("order-1");
    expect(orderKey({ ...order, deliveryNote: "Ring twice" })).toBe(key);
    expect(orderKey({ ...order, deliveryNote: "Knock" })).not.toBe(key);
  });

  it("keeps none of the order's details in the browser", () => {
    orderKey(order);
    expect(localStorage.getItem("drone-order-key")).not.toContain("Stockholm");
  });
});

describe("the cart of an order paid on Stripe's page", () => {
  const burger = { id: 2, name: "Classic Burger", nameSv: "Klassisk burgare", category: "burgers", price: 99, image: "burger.png", description: "", descriptionSv: "" };

  beforeEach(() => {
    addToCart(burger);
    orderKey(order);
    rememberOrder("order-1");
  });

  it("is emptied by that order's confirmation, and by no other's", () => {
    clearPaidCart("order-2");
    expect(getCart()).toHaveLength(1);
    clearPaidCart("order-1");
    expect(getCart()).toEqual([]);
  });

  it("is not emptied when the same order came back with nothing to pay, and the key stays", () => {
    const key = orderKey(order);
    forgetPayment();
    clearPaidCart("order-1");
    expect(getCart()).toHaveLength(1);
    expect(orderKey(order)).toBe(key);
  });
});
