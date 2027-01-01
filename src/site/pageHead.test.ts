import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pageFile, pageFiles } from "./pageHead";
import { pageTitle } from "./pageTitle";
import { langOf, pages, routes, SITE, sitemapPages } from "./routes";

const root = fileURLToPath(new URL("../../", import.meta.url));
const files = new Map(pageFiles(readFileSync(`${root}index.html`, "utf8")).map((f) => [f.fileName, f.source]));
const addresses = pages.flatMap((p) => [p.sv, p.en]);
const description = (path: string) => /name="description" content="([^"]+)"/.exec(files.get(pageFile(path)) ?? "")?.[1];

describe("the file of each address", () => {
  it.each(addresses)("has its own title, its language, one description and a picture that exists (%s)", (path) => {
    const page = files.get(pageFile(path)) ?? "";
    expect(page).toContain(`<html lang="${langOf(path)}"`);
    expect(page.match(/<title>/g)).toHaveLength(1);
    expect(page).toContain(`<title>${pageTitle(path)}</title>`);
    expect(page).toContain(`property="og:title" content="${pageTitle(path)}"`);
    expect(page.match(/name="description"/g)).toHaveLength(1);
    const picture = /property="og:image" content="([^"]+)"/.exec(page)?.[1] ?? "";
    expect(picture.startsWith(`${SITE}/`)).toBe(true);
    expect(existsSync(`${root}public${picture.slice(SITE.length)}`)).toBe(true);
  });

  it("describes each page the sitemap lists in words of its own", () => {
    const listed = sitemapPages.flatMap((p) => [p.sv, p.en]).map(description);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("gives the 404 a file, and writes nothing else", () => {
    expect(files.get("404.html")).toContain("<title>Page not found · Drone Delights</title>");
    expect(files.size).toBe(addresses.length + 1);
    expect(pageFile(routes.en.home)).toBe("en.html");
  });

  it("is what nginx serves, with status 404 for an address that has none", () => {
    const docker = readFileSync(`${root}Dockerfile.deploy`, "utf8");
    expect(docker).toContain("error_page 404 /404.html;");
    expect(docker).toContain("location / { try_files $uri $uri.html =404; }");
  });
});
