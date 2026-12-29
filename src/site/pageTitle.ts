// The title of the browser tab for an address: the page's own name before the shop's. LangRoot.tsx writes it on every
// route change. index.html holds the shop's name alone, which is what shows until the application runs.
import { dictionary } from "../i18n/dictionary";
import { privacy } from "./privacy";
import { langOf, routeKeys, routes, type RouteKey } from "./routes";

export function pageTitle(path: string): string {
  const lang = langOf(path);
  const t = dictionary[lang];
  // A page added to routes.ts needs its name here: the Record type refuses a list that misses a key.
  const names: Record<RouteKey, string> = {
    home: "",
    menu: t.header.menu,
    cart: t.cart.inCartTitle,
    checkout: t.checkout.title,
    confirmation: t.confirmation.pageName,
    login: t.auth.loginTitle,
    profile: t.profile.title,
    privacy: privacy[lang].title,
  };
  const key = routeKeys.find((k) => routes[lang][k] === path);
  // An unknown address shows the 404, which speaks English first.
  const name = key ? names[key] : dictionary.en.notFound.title;
  return name ? `${name} · ${t.header.title}` : t.header.title;
}
