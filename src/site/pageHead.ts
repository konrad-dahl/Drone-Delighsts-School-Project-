// What a shared link and a search result show. The page is one HTML file that React fills in, and whoever reads a link for its
// preview runs no script, so the build writes one file for every address in routes.ts, each with its own title, and one for
// the 404 (vite.config.ts). nginx serves the file of the address and answers 404 for the rest (Dockerfile.deploy).
import type { Lang } from "../i18n/dictionary";
import { pageTitle } from "./pageTitle";
import { langOf, routeKeys, routes, SITE } from "./routes";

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

// The menu and the privacy page say what they hold. The other pages carry the shop's own description.
const DESCRIPTIONS: Record<string, string> = {
  [routes.sv.menu]: "Hela menyn hos Drone Delights, med priser: förrätter, varmrätter, drycker och desserter.",
  [routes.en.menu]: "The whole Drone Delights menu, with prices: starters, main courses, drinks and desserts.",
  [routes.sv.privacy]: "Vad Drone Delights sparar om dig, varför och vilka andra som får det.",
  [routes.en.privacy]: "What Drone Delights stores about you, why, and who else receives it.",
};

/** The file nginx serves for an address: /en/menu is en/menu.html, and the root is index.html. */
export const pageFile = (path: string) => (path === "/" ? "index.html" : `${path.slice(1)}.html`);

/** The address the 404 page is built for. No page has it, so its title is the 404's. */
const NOT_FOUND = "/404";

/** Every file of the build that holds a page: one for each address in both languages, and the 404. */
export function pageFiles(html: string): { fileName: string; source: string }[] {
  const paths = (["sv", "en"] as const).flatMap((lang) => routeKeys.map((key) => routes[lang][key]));
  return [...paths, NOT_FOUND].map((path) => ({ fileName: pageFile(path), source: pageHead(html, path) }));
}

/** index.html with the language, the title and the head of one address. */
function pageHead(html: string, path: string): string {
  const lang: Lang = langOf(path);
  const { picture, locale } = HEAD[lang];
  const description = DESCRIPTIONS[path] ?? HEAD[lang].description;
  const title = pageTitle(path);
  const tags = [
    `<meta name="description" content="${description}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="${locale}" />`,
    `<meta property="og:image" content="${SITE}/share-${lang}.jpg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${picture}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ];
  return html
    .replace(/<html lang="[a-z]+"/, `<html lang="${lang}"`)
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>\n    ${tags.join("\n    ")}`);
}
