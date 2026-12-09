# Drone Delights

A drone-based food delivery concept — [drone-delights.portfolio.konradsystems.se](https://drone-delights.portfolio.konradsystems.se)

Menu, cart, checkout and order tracking, in English and Swedish. Built from an
empty folder to something a stranger can use without being told how.

## Stack

React 19 · Vite · SCSS · React Router · i18next · json-server

## Structure

The interface is a single-page application; the data lives behind a small REST
API. The frontend is built with its API path baked in and the reverse proxy
strips that prefix, so requests are same-origin — no CORS, and no hard-coded
hostname to change between environments.

```
src/            application
src/styles/     tokens.scss holds the colours, type and spacing; the other files build on it
public/assets/  dish photos as WebP (products in the API still name a .png, and
                src/utils/images.js maps the name)
db.json         seed data (products, orders, users)
```

The look follows the portfolio's system: Schibsted Grotesk (bundled, no font
request leaves the server), the same colour roles, pill buttons, hairline rules
and one motion curve. The colours are Drone Delights' own: coral and peach on
cream, with a sun yellow, and a dark theme that keeps them.

## Running locally

```bash
npm install
npm run server                                   # the API on :3001
VITE_API_URL=http://localhost:3001 npm run dev   # the application
```

The application reads the API address from `VITE_API_URL`; in production it is
`/api`, which the reverse proxy forwards to the API. json-server writes new
orders and users into `db.json`, so `git restore db.json` puts the seed data
back.

## Preview on the server

`preview start drone-delights <port> --src <clone>` (the `preview` verb on my
server, described in `system_bash_utils.md`) serves the application through Vite
and starts a json-server on a fresh copy of `db.json` behind a proxy at `/api`,
the same shape as production. `--prod` serves a build instead of the dev server.
`preview stop` ends both and deletes the copy. Nothing in the preview calls a
service outside the server.

## Deployment

Two containers on one isolated network: the built site served by nginx, and the
API with a persistent volume — so orders and users survive a redeploy, which
they did not on the previous host.

Push to `main` → CI lints and builds → the deploy workflow rebuilds on my
server. The site image is rebuilt on every push; the API container is created
only when its image is missing, so a deployment never resets the data. Both
containers run on that server alone and call no outside service.
