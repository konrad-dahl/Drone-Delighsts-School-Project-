// The site's Content-Security-Policy (at the edge) allows scripts from the site's own files and Clerk's hosts, and no inline
// script. A page with an inline script would be blocked there, so the page carries none and the theme script is a file.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const html = readFileSync(`${root}index.html`, "utf8");

describe("index.html under the content policy", () => {
  it("has no inline script", () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attributes, body] of scripts) {
      expect(attributes, "every script names a file").toMatch(/\bsrc="/);
      expect(body.trim(), "a script with a src holds no code").toBe("");
    }
  });
  it("has no inline event handler or inline javascript link", () => {
    expect(/\son[a-z]+\s*=/i.test(html)).toBe(false);
    expect(/href\s*=\s*"javascript:/i.test(html)).toBe(false);
  });
  it("loads the theme script from a file that exists, before the application", () => {
    const theme = html.indexOf('src="/theme-init.js"');
    const app = html.indexOf('src="/src/main.jsx"');
    expect(theme).toBeGreaterThan(-1);
    expect(theme).toBeLessThan(app);
    expect(readFileSync(`${root}public/theme-init.js`, "utf8")).toContain('localStorage.getItem("theme")');
  });
});
