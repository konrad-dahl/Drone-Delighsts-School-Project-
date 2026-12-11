// Canonical and alternates per address.
import { describe, expect, it } from "vitest";
import { cleanPath, headLinks } from "./headLinks";
import { pages, routes, SITE } from "./routes";

describe("headLinks", () => {
  it("gives a page its canonical and the three alternates", () => {
    const links = headLinks(routes.en.menu);
    expect(links[0]).toEqual({ rel: "canonical", href: `${SITE}${routes.en.menu}` });
    expect(links.filter((l) => l.rel === "alternate").map((l) => l.hreflang)).toEqual(["en-GB", "sv-SE", "x-default"]);
  });
  it("points each alternate at its own address, with Swedish as the x-default", () => {
    const links = headLinks(routes.sv.menu);
    const href = (h: string) => links.find((l) => l.hreflang === h)?.href;
    expect(href("en-GB")).toBe(`${SITE}${routes.en.menu}`);
    expect(href("sv-SE")).toBe(`${SITE}${routes.sv.menu}`);
    expect(href("x-default")).toBe(`${SITE}${routes.sv.menu}`);
  });
  it("writes the root without a trailing slash", () => {
    const home = headLinks("/");
    expect(home[0].href).toBe(SITE);
    expect(home.find((l) => l.hreflang === "x-default")?.href).toBe(SITE);
  });
  it("gives every page of both languages its links", () => {
    for (const p of pages) {
      expect(headLinks(p.en)).toHaveLength(4);
      expect(headLinks(p.sv)).toHaveLength(4);
    }
  });
  it("accepts a trailing slash", () => {
    expect(headLinks("/en/menu/")).toEqual(headLinks("/en/menu"));
  });
  it("gives an unlisted address no links", () => {
    expect(headLinks("/nope")).toEqual([]);
  });
});

describe("cleanPath", () => {
  it("strips trailing slashes and keeps the root", () => {
    expect(cleanPath("/")).toBe("/");
    expect(cleanPath("/en/")).toBe("/en");
    expect(cleanPath("/menu//")).toBe("/menu");
  });
});
