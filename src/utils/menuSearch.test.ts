// The menu's search, against the menu itself.
import { describe, expect, it } from "vitest";
import products from "../../server/seed/products.json";
import { searchDishes } from "./menuSearch";

const found = (term: string, lang: "sv" | "en" = "en") => searchDishes(products, term, lang).map((dish) => dish.id);

describe("searchDishes", () => {
  it("finds a dish with spaces around the word, in any case", () => {
    expect(found("burger ")).toEqual([2]);
    expect(found("  CLASSIC   burger")).toEqual([2]);
  });

  it("finds a dish by a word of its description, in the page's language", () => {
    expect(found("noodles")).toEqual([15]);
    expect(found("nudlar", "sv")).toEqual([15]);
    expect(found("fries")).toEqual([8]);
    expect(found("crackers")).toEqual([17]);
    expect(found("noodles", "sv")).toEqual([]);
  });

  it("asks for every word", () => {
    expect(found("chicken rice")).toEqual([10]);
    expect(found("zzz")).toEqual([]);
  });

  it("gives the whole menu for an empty field", () => {
    expect(found("   ")).toHaveLength(products.length);
  });
});
