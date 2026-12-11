// The sitemap, built from routes.ts. vite.config.ts writes it into the build as sitemap.xml.
import { sitemapPages, SITE } from "./routes";

const abs = (path: string) => (path === "/" ? SITE : `${SITE}${path}`);

export function sitemapXml(): string {
  const url = (loc: string, p: { en: string; sv: string }) =>
    [
      `  <url>`,
      `    <loc>${abs(loc)}</loc>`,
      `    <xhtml:link rel="alternate" hreflang="en-GB" href="${abs(p.en)}"/>`,
      `    <xhtml:link rel="alternate" hreflang="sv-SE" href="${abs(p.sv)}"/>`,
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(p.sv)}"/>`,
      `  </url>`,
    ].join("\n");
  const entries = sitemapPages.flatMap((p) => [p.en, p.sv].map((u) => url(u, p)));
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">`,
    ...entries,
    `</urlset>`,
    ``,
  ].join("\n");
}
