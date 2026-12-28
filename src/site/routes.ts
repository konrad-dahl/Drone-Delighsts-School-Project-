// Every address of the site, in both languages. The switch, the alternate links and the sitemap read this one file.
import type { Lang } from "../i18n/dictionary";

export const SITE = "https://drone-delights.konradsystems.se"; // the public address, no trailing slash

// One key per page, full paths as values: Swedish at the root, English under /en. The slugs of the app's pages are the
// same in both languages (/menu and /en/menu), so a link to an order or a confirmation keeps working. The privacy page
// is a text page and has a slug of its own in each language (/integritet and /en/privacy).
const en = {
  home: "/en",
  menu: "/en/menu",
  cart: "/en/cart",
  checkout: "/en/checkout",
  confirmation: "/en/confirmation",
  login: "/en/login",
  profile: "/en/profile",
  privacy: "/en/privacy",
} as const;

export type RouteKey = keyof typeof en;

// Annotated with the English keys: a page missing in Swedish does not compile.
const sv: Record<RouteKey, string> = {
  home: "/",
  menu: "/menu",
  cart: "/cart",
  checkout: "/checkout",
  confirmation: "/confirmation",
  login: "/login",
  profile: "/profile",
  privacy: "/integritet",
};

export const routes = { en, sv };

export const routeKeys = Object.keys(en) as RouteKey[];

type Pair = { en: string; sv: string };

const pair = (key: RouteKey): Pair => ({ en: en[key], sv: sv[key] });

/** Every page with its address in each language: the switch and the alternate links read this list. */
export const pages: Pair[] = routeKeys.map(pair);

/** The pages the sitemap lists. Cart, checkout, confirmation, login and profile hold a visitor's own state and stay out. */
export const sitemapPages: Pair[] = (["home", "menu", "privacy"] as const).map(pair);

/** The language an address belongs to: Swedish is the default and lives at the root; English pages live under /en. */
export function langOf(path: string): Lang {
  return path === "/en" || path.startsWith("/en/") ? "en" : "sv";
}

/** The same page in the other language; an address without a counterpart leads to the other language's home page.
 *  The match is exact: paths carry no trailing slash, and a query string or a hash does not survive the switch. */
export function otherLang(lang: Lang, path: string): string {
  const to = lang === "en" ? "sv" : "en";
  const hit = pages.find((p) => p[lang] === path);
  return hit ? hit[to] : routes[to].home;
}
