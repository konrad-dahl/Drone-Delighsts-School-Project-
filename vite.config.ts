/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { sitemapXml } from "./src/site/sitemapXml";

// Writes sitemap.xml into every build, from the pages listed in src/site/routes.ts.
const sitemap = (): Plugin => ({
  name: "sitemap",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml() });
  },
});

// The API answers under /api. `npm run dev` and `npm run preview` forward that prefix to it; the address of the
// API process is API_PROXY_TARGET (http://127.0.0.1:3001 by default). Nothing is rewritten, so the path the browser
// asks for is the path the API serves.
const apiProxy = { "/api": { target: process.env.API_PROXY_TARGET ?? "http://127.0.0.1:3001" } };

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), sitemap()],
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  test: { include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.js"] },
});
