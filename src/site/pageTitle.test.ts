// Every page has a title of its own, in the language of its address.
import { describe, expect, it } from "vitest";
import { pageTitle } from "./pageTitle";
import { routeKeys, routes } from "./routes";

describe("pageTitle", () => {
  it.each(["sv", "en"] as const)("gives every page in %s a title no other page there has", (lang) => {
    const titles = routeKeys.map((key) => pageTitle(routes[lang][key]));
    expect(new Set(titles).size).toBe(routeKeys.length);
  });

  it("puts the page's name before the shop's, and leaves the home page with the shop's", () => {
    expect(pageTitle(routes.sv.menu)).toBe("Meny · Drone Delights");
    expect(pageTitle(routes.en.cart)).toBe("Your cart · Drone Delights");
    expect(pageTitle(routes.sv.home)).toBe("Drone Delights");
    expect(pageTitle(routes.en.home)).toBe("Drone Delights");
  });

  it("calls an unknown address not found", () => {
    expect(pageTitle("/nope")).toBe("Page not found · Drone Delights");
  });
});
