// What a shared link and a search result show. The page is one HTML file that React fills in, and whoever reads a link for its
// preview runs no script, so the build writes these tags into a file for each language (vite.config.ts) and nginx serves
// en.html under /en (Dockerfile.deploy).
import type { Lang } from "../i18n/dictionary";
import { SITE } from "./routes";

const HEAD = {
  sv: {
    description: "Drone Delights är ett koncept för matleverans. Beställ från menyn, så kommer maten med drönare.",
    picture: "Snabbmat, levererad snabbare. En skål ramen sedd uppifrån.",
    locale: "sv_SE",
  },
  en: {
    description: "Drone Delights is a food delivery concept. Order from the menu and a drone brings the food.",
    picture: "Fast food, delivered faster. A bowl of ramen seen from above.",
    locale: "en_GB",
  },
} as const;

/** index.html with the language and the head of one language. */
export function pageHead(html: string, lang: Lang): string {
  const { description, picture, locale } = HEAD[lang];
  const tags = [
    `<meta name="description" content="${description}" />`,
    `<meta property="og:title" content="Drone Delights" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="${locale}" />`,
    `<meta property="og:image" content="${SITE}/share-${lang}.jpg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${picture}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ];
  return html.replace(/<html lang="[a-z]+"/, `<html lang="${lang}"`).replace("</title>", `</title>\n    ${tags.join("\n    ")}`);
}
