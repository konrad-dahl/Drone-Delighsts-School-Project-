import { describe, expect, it } from "vitest";
import { orderNumber } from "./orderNumber";

describe("the order number a person sees", () => {
  it("pads short ids to four digits", () => {
    expect(orderNumber(7)).toBe("0007");
    expect(orderNumber(42)).toBe("0042");
  });
  it("leaves longer ids whole", () => {
    expect(orderNumber(12345)).toBe("12345");
  });
});
