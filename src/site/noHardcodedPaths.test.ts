// Every address a component links to comes from routes.ts. This reads the source and finds none written out by hand.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL("..", import.meta.url));

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}${e.name}`;
    return e.isDirectory() ? files(`${full}/`) : [full];
  });

const code = files(src).filter((f) => /\.(js|jsx|ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f) && !f.endsWith("/site/routes.ts"));

const quoted = /["'`]\/(en(\/[a-z-]*)?|menu|cart|checkout|confirmation|login|profile)["'`/]/;
const rootLink = /(\bto=|\bto:|navigate\()\s*\{?\s*["'`]\/["'`]/;

describe("page addresses", () => {
  it("reads some source files", () => {
    expect(code.length).toBeGreaterThan(10);
  });
  it("are written in routes.ts only", () => {
    for (const file of code) {
      const text = readFileSync(file, "utf8");
      expect(quoted.test(text), `${file} writes a page address`).toBe(false);
      expect(rootLink.test(text), `${file} links to the root by hand`).toBe(false);
    }
  });
});
