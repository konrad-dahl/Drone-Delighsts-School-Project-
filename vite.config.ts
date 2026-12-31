/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { pageHead } from "./src/site/pageHead";
import { sitemapXml } from "./src/site/sitemapXml";

// Writes sitemap.xml into every build, from the pages listed in src/site/routes.ts.
const sitemap = (): Plugin => ({
  name: "sitemap",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml() });
  },
});

// Two copies of the page, each with its own language's head: index.html in Swedish and en.html in English.
const pageHeads = (): Plugin => ({
  name: "page-heads",
  enforce: "post",
  generateBundle(_options, bundle) {
    const page = bundle["index.html"];
    if (page?.type !== "asset") throw new Error("the build has no index.html");
    const html = String(page.source);
    page.source = pageHead(html, "sv");
    this.emitFile({ type: "asset", fileName: "en.html", source: pageHead(html, "en") });
  },
});

// The API answers under /api. `npm run dev` and `npm run preview` forward that prefix to it; the address of the
// API process is API_PROXY_TARGET (http://127.0.0.1:3001 by default). Nothing is rewritten, so the path the browser
// asks for is the path the API serves.
const apiProxy = { "/api": { target: process.env.API_PROXY_TARGET ?? "http://127.0.0.1:3001" } };

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), sitemap(), pageHeads()],
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  test: { include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.js"] },
});
