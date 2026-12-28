// The language logic: langOf, otherLang and the shape of routes.ts.
import { describe, expect, it } from "vitest";
import { langOf, otherLang, pages, routeKeys, routes, sitemapPages } from "./routes";

describe("langOf", () => {
  it("reads English from /en and /en/...", () => {
    expect(langOf("/en")).toBe("en");
    expect(langOf("/en/menu")).toBe("en");
  });
  it("reads every other address as Swedish", () => {
    expect(langOf("/")).toBe("sv");
    expect(langOf("/menu")).toBe("sv");
    expect(langOf("/english")).toBe("sv");
    expect(langOf("/enigma")).toBe("sv");
  });
});

describe("otherLang", () => {
  it("leads every page to its counterpart and back", () => {
    for (const p of pages) {
      expect(otherLang("en", p.en)).toBe(p.sv);
      expect(otherLang("sv", p.sv)).toBe(p.en);
    }
  });
  it("leads an unlisted address to the other language's home page", () => {
    expect(otherLang("en", "/en/unknown")).toBe(routes.sv.home);
    expect(otherLang("sv", "/okand")).toBe(routes.en.home);
  });
  it("matches exactly: a query string does not survive the switch", () => {
    expect(otherLang("en", "/en/menu?x=1")).toBe(routes.sv.home);
  });
});

describe("routes", () => {
  it("keeps English under /en and Swedish at the root, with no trailing slash", () => {
    for (const path of Object.values(routes.en)) expect(path === "/en" || path.startsWith("/en/")).toBe(true);
    for (const path of Object.values(routes.sv)) expect(path === "/" || !path.startsWith("/en")).toBe(true);
    for (const path of [...Object.values(routes.en), ...Object.values(routes.sv)]) expect(path === "/" || !path.endsWith("/")).toBe(true);
  });
  it("gives every language the same pages", () => {
    expect(Object.keys(routes.sv).sort()).toEqual(Object.keys(routes.en).sort());
    expect([...routeKeys].sort()).toEqual(Object.keys(routes.en).sort());
  });
  it("gives every page one address per language, with no address shared", () => {
    const all = [...Object.values(routes.en), ...Object.values(routes.sv)];
    expect(new Set(all).size).toBe(all.length);
  });
  it("lists every page in pages, and the public ones in the sitemap", () => {
    expect(pages).toHaveLength(routeKeys.length);
    expect(sitemapPages.map((p) => p.sv)).toEqual([routes.sv.home, routes.sv.menu, routes.sv.privacy]);
    for (const p of sitemapPages) expect(pages).toContainEqual(p);
  });
});
