// Every sitemap entry carries the alternates.
import { describe, expect, it } from "vitest";
import { routes, sitemapPages, SITE } from "./routes";
import { sitemapXml } from "./sitemapXml";

describe("sitemapXml", () => {
  const xml = sitemapXml();
  const count = (s: string) => xml.split(s).length - 1;

  it("has one url per address of every listed page", () => {
    expect(count("<url>")).toBe(sitemapPages.length * 2);
  });
  it("gives every url the en-GB, sv-SE and x-default alternates", () => {
    expect(count('hreflang="en-GB"')).toBe(count("<url>"));
    expect(count('hreflang="sv-SE"')).toBe(count("<url>"));
    expect(count('hreflang="x-default"')).toBe(count("<url>"));
  });
  it("writes the Swedish home page as the bare site address", () => {
    expect(xml).toContain(`<loc>${SITE}</loc>`);
  });
  it("leaves out the pages that hold a visitor's own state", () => {
    for (const key of ["cart", "checkout", "confirmation", "login", "profile"] as const) {
      expect(xml).not.toContain(`${SITE}${routes.sv[key]}<`);
      expect(xml).not.toContain(`${SITE}${routes.en[key]}<`);
    }
  });
});
