import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pageHead } from "./pageHead";
import { SITE } from "./routes";

const root = fileURLToPath(new URL("../../", import.meta.url));
const html = readFileSync(`${root}index.html`, "utf8");

describe("the head of each language's page", () => {
  it.each(["sv", "en"] as const)("says its language, one description and a picture that exists (%s)", (lang) => {
    const page = pageHead(html, lang);
    expect(page).toContain(`<html lang="${lang}"`);
    expect(page.match(/name="description"/g)).toHaveLength(1);
    const picture = /property="og:image" content="([^"]+)"/.exec(page)?.[1] ?? "";
    expect(picture.startsWith(`${SITE}/`)).toBe(true);
    expect(existsSync(`${root}public${picture.slice(SITE.length)}`)).toBe(true);
  });
  it("is served by nginx for the English addresses", () => {
    const docker = readFileSync(`${root}Dockerfile.deploy`, "utf8");
    expect(docker).toContain("location = /en { try_files /en.html =404; }");
    expect(docker).toContain("location /en/ { try_files $uri /en.html; }");
  });
});
