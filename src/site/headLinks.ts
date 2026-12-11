// The canonical and alternate links of one address, as plain data. LangRoot.tsx writes them into <head> on every route change.
import { langOf, pages, SITE } from "./routes";

export type HeadLink = { rel: "canonical" | "alternate"; href: string; hreflang?: string };

const abs = (path: string) => (path === "/" ? SITE : `${SITE}${path}`);

/** The address without a trailing slash (the root stays "/"), the form routes.ts lists. */
export function cleanPath(pathname: string) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;
}

/** Canonical plus the page in both languages (Swedish is the x-default); an address routes.ts does not list gets none (the 404). */
export function headLinks(pathname: string): HeadLink[] {
  const path = cleanPath(pathname);
  const page = pages.find((p) => p[langOf(path)] === path);
  if (!page) return [];
  return [
    { rel: "canonical", href: abs(path) },
    { rel: "alternate", hreflang: "en-GB", href: abs(page.en) },
    { rel: "alternate", hreflang: "sv-SE", href: abs(page.sv) },
    { rel: "alternate", hreflang: "x-default", href: abs(page.sv) },
  ];
}
