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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), sitemap()],
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
