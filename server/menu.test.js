// The menu file: one plain sentence for every dish, and a photo whose source is written down.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { products } from "./seed.js";
import { foodSrc } from "../src/utils/images.js";

const FOOD = new URL("../public/assets/food/", import.meta.url);

describe("the menu", () => {
  it("has no long dash in any dish text", () => {
    for (const { name, nameSv, description, descriptionSv } of products) {
      for (const text of [name, nameSv, description, descriptionSv]) expect(text).not.toMatch(/[–—]/);
    }
  });

  it("has one photo for each dish, and a row in SOURCES.md for each photo", () => {
    // The front page shows one photo of its own.
    const photos = [...products.map((p) => foodSrc(p.image).split("/").pop()), "hero-pizza.webp"];
    expect(readdirSync(FOOD).filter((file) => file !== "SOURCES.md").sort()).toEqual([...photos].sort());
    const sources = readFileSync(new URL("SOURCES.md", FOOD), "utf8");
    for (const photo of photos) expect(sources).toContain(`| ${photo} |`);
  });
});
