# Drone Delights

A drone-based food delivery concept — [drone-delights.konradsystems.se](https://drone-delights.konradsystems.se)

Menu, cart, checkout and order tracking, in English and Swedish. Built from an
empty folder to something a stranger can use without being told how.

## Stack

React 19 · Vite · SCSS · React Router · TypeScript for the language files · Vitest · json-server

## Structure

The interface is a single-page application; the data lives behind a small REST
API. The frontend is built with its API path baked in and the reverse proxy
strips that prefix, so requests are same-origin — no CORS, and no hard-coded
hostname to change between environments.

```
src/            application
src/i18n/       dictionary.ts, every string in both languages
src/site/       routes.ts (every address), the route table, the page frame, head links, sitemap
src/styles/     tokens.scss holds the colours, type and spacing; the other files build on it
public/assets/  dish photos as WebP (products in the API still name a .png, and
                src/utils/images.js maps the name)
db.json         seed data (products, orders, users)
```

The look follows the portfolio's system: Schibsted Grotesk (bundled, no font
request leaves the server), the same colour roles, pill buttons, hairline rules
and one motion curve. The colours are Drone Delights' own: coral and peach on
cream, with a sun yellow, and a dark theme that keeps them.

## Language

The language is in the address: Swedish at the root, English under `/en`. The
home page is `/` and `/en`, and every other page keeps its slug in both
languages (`/menu` and `/en/menu`, then `cart`, `checkout`, `confirmation`,
`login` and `profile`). The shared language template asks for a Swedish slug of
its own per page; the app's pages are functional addresses that order and
confirmation links rely on, so they keep one slug.

- `src/site/routes.ts` lists every page in both languages (`routes`), the pages
  that belong in the sitemap, and the two helpers `langOf` (the language of an
  address) and `otherLang` (the same page in the other language). Every link,
  redirect and `navigate` call builds its path from `routes[lang]`.
- `src/site/routeTable.tsx` maps each route key to its page component and
  registers both languages. A key without a component does not compile.
- `src/i18n/dictionary.ts` holds all text as `dictionary.en` and `dictionary.sv`.
  A page takes `lang` from its route and reads `const t = dictionary[lang]`. A
  string with a value in it is a function (`t.price(89)`). The Swedish object is
  typed against the English one, so a missing key stops `npm run typecheck`.
- The switch in the header is a plain link to the same page in the other
  language, labelled SV or EN. The router state travels with it, so a
  confirmation or a login that came from the checkout keeps working.
- `src/site/LangRoot.tsx` wraps every page: it sets `<html lang>` and writes the
  canonical and hreflang links (`en-GB`, `sv-SE`, and `x-default` pointing at
  Swedish). The build writes `sitemap.xml` with the same alternates for the home
  and menu pages, and `public/robots.txt` points at it.
- An unknown address shows a 404 with English text first and Swedish below. The
  nginx fallback answers with status 200 for it.

No language library, no detection, no cookie and no stored language: the visitor
gets the language of the address they opened.

## Running locally

```bash
npm install
npm run server                                   # the API on :3001
VITE_API_URL=http://localhost:3001 npm run dev   # the application
```

`npm test` runs the Vitest tests (address helpers, dictionary parity, head links,
sitemap, route table), `npm run typecheck` checks the TypeScript files and
`npm run lint` runs ESLint.

The application reads the API address from `VITE_API_URL`; in production it is
`/api`, which the reverse proxy forwards to the API. json-server writes new
orders and users into `db.json`, so `git restore db.json` puts the seed data
back.

## Preview on the server

`preview start drone-delights <port> --src <clone>` (the `preview` verb on my
server, described in `system_bash_utils.md`) serves the application through Vite
and starts a json-server on a fresh copy of `db.json` behind a proxy at `/api`,
the same shape as production. `--prod` serves a built copy with hot reload off.
`preview stop` ends both and deletes the copy. Nothing in the preview calls a
service outside the server.

## Deployment

Two containers on one isolated network: the built site served by nginx, and the
API with a persistent volume — so orders and users survive a redeploy, which
they did not on the previous host.

Push to `main` → CI lints, type-checks, tests and builds → the deploy workflow
rebuilds on my server. The site image is rebuilt on every push; the API
container is created only when its image is missing, so a deployment never
resets the data. Both containers run on that server alone and call no outside
service.
