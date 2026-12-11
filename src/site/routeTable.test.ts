// The route table answers every address routes.ts builds, in both languages, and the catch-all answers the rest.
import { matchRoutes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { routeKeys, routes } from "./routes";
import { pageTable, routeObjects } from "./routeTable";

const leafPath = (path: string) => matchRoutes(routeObjects, path)?.at(-1)?.route.path;

describe("route table", () => {
  it("has a page component for every route key", () => {
    expect(Object.keys(pageTable).sort()).toEqual([...routeKeys].sort());
  });
  it("matches every address routes.ts builds, in both languages", () => {
    for (const lang of ["en", "sv"] as const) {
      for (const key of routeKeys) {
        expect(leafPath(routes[lang][key]), `${lang} ${key}`).toBe(routes[lang][key]);
      }
    }
  });
  it("sends every other address to the 404", () => {
    for (const path of ["/nope", "/en/nope", "/menu/extra", "/en/menu/extra", "/sv", "/sv/menu"]) {
      expect(leafPath(path), path).toBe("*");
    }
  });
});
