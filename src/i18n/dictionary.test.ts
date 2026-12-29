// Both languages carry the same keys, and no string is empty.
import { describe, expect, it } from "vitest";
import { dictionary } from "./dictionary";

type Leaf = string | ((...args: never[]) => string);

const leaves = (o: object, prefix = ""): [string, Leaf][] =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? leaves(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v as Leaf] as [string, Leaf]],
  );

// A function string takes one value: a number or, for the card ending, the last four digits.
const render = (leaf: Leaf) => (typeof leaf === "function" ? (leaf as (v: unknown) => string)(5) : leaf);

describe("dictionary", () => {
  it("has the same keys in English and Swedish", () => {
    const keys = (lang: "en" | "sv") => leaves(dictionary[lang]).map(([k]) => k).sort();
    expect(keys("sv")).toEqual(keys("en"));
  });
  it("has the same kind of value (text or function) under each key", () => {
    const kinds = (lang: "en" | "sv") => leaves(dictionary[lang]).map(([k, v]) => `${k}:${typeof v}`).sort();
    expect(kinds("sv")).toEqual(kinds("en"));
  });
  it("has no empty string in either language", () => {
    for (const lang of ["en", "sv"] as const) {
      for (const [key, leaf] of leaves(dictionary[lang])) {
        expect(render(leaf), `${lang}.${key}`).not.toBe("");
      }
    }
  });
  it("writes a price with the currency of the language", () => {
    expect(dictionary.en.price(120)).toBe("120 SEK");
    expect(dictionary.sv.price(120)).toBe("120 kr");
  });
  it("counts dishes with a singular and a plural", () => {
    expect(dictionary.en.menu.count(1)).toBe("1 dish");
    expect(dictionary.en.menu.count(0)).toBe("0 dishes");
    expect(dictionary.en.menu.count(7)).toBe("7 dishes");
    expect(dictionary.sv.menu.count(1)).toBe("1 rätt");
    expect(dictionary.sv.menu.count(0)).toBe("0 rätter");
    expect(dictionary.sv.menu.count(7)).toBe("7 rätter");
  });
  it("puts a value into its sentence", () => {
    expect(dictionary.en.menu.addToCart(1)).toBe("Add to cart");
    expect(dictionary.sv.menu.addToCart(3)).toBe("Lägg 3 i kundvagnen");
    expect(dictionary.en.menu.setQuantity(3)).toBe("Set quantity to 3");
    expect(dictionary.sv.menu.setQuantity(3)).toBe("Ange antal till 3");
    expect(dictionary.en.confirmation.cardEndingLabel("4242")).toBe("Card ending in ****4242");
    expect(dictionary.sv.auth.demoContinueAs("Jane")).toBe("Fortsätt som Jane");
    expect(dictionary.en.header.accountAria("Jane")).toBe("Account: Jane");
    expect(dictionary.sv.header.accountAria("Jane")).toBe("Konto: Jane");
    expect(dictionary.en.footer.copyright(2026)).toBe("© 2026 Drone Delights");
  });
});
