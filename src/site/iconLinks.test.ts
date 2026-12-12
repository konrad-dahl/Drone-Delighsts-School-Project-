// The build copies public/ to the site's root and leaves src/ behind. An icon link into src/ works in the dev server and
// answers with the page itself on the live site, so every icon the page names is a file in public/.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const html = readFileSync(`${root}index.html`, "utf8");
const icons = [...html.matchAll(/<link\b[^>]*\brel="(?:icon|apple-touch-icon)"[^>]*>/gi)].map((match) => match[0]);

describe("the icons named in index.html", () => {
  it("names the SVG icon, a PNG icon and the touch icon", () => {
    expect(icons.length).toBeGreaterThanOrEqual(3);
  });
  it("points every icon at a file in public/", () => {
    for (const link of icons) {
      const href = /\bhref="([^"]+)"/.exec(link)?.[1] ?? "";
      expect(href, link).toMatch(/^\/[^/]/);
      expect(href, `${link} stays out of src/`).not.toMatch(/^\/src\//);
      expect(existsSync(`${root}public${href}`), `public${href} exists`).toBe(true);
    }
  });
});
