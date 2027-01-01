# Drone Delights

A drone-based food delivery concept — [drone-delights.konradsystems.se](https://drone-delights.konradsystems.se)

A shop from the menu to the money: cart, checkout, payment on Stripe's own page, a
signed confirmation, order tracking and refunds, in English and Swedish. Stripe runs
in test mode, because nothing is delivered and so nobody may be charged. Pay with the
card `4242 4242 4242 4242`, any future date and any code.

```mermaid
sequenceDiagram
  actor Customer
  participant Shop as Shop (browser)
  participant API as API and database
  participant Stripe
  Customer->>Shop: places the order
  Shop->>API: the dishes, never a price
  API->>API: counts the total, saves the order as awaiting payment
  API->>Stripe: opens a payment page for that order
  Stripe-->>Customer: pays on Stripe's page
  Stripe->>API: signed message: paid
  API->>API: checks signature, amount and that the message is new
  API-->>Shop: the order is paid
  Note over API,Stripe: A lost message is caught by a sweep every ten minutes
  Customer->>Shop: cancels
  API->>Stripe: refund
```

How each step holds up, and what happens when one fails, is under
[Payment through Stripe](#payment-through-stripe).

## Stack

React 19 · Vite · SCSS · React Router · TypeScript and type-checked JavaScript · Vitest · Playwright ·
a Node 22 API on the built-in `node:sqlite` · Stripe Checkout, called over `fetch` · Clerk, through the shared
[clerk-kit](https://github.com/konrad-dahl/clerk-kit) (pinned at `v0.11.0`)

## Structure

The interface is a single-page application; the data lives behind a small REST
API that checks who is asking. The frontend is built with its API path baked in
(`/api`) and the reverse proxy forwards that path to the API with the prefix
kept, so requests are same-origin: no CORS, and no hard-coded hostname to change
between environments.

```
src/            application
src/auth/       the sign-in provider, the route guard and the demo sign-in
src/api/        the calls to the API (menu, orders, account)
src/utils/      the cart, the delivery profile, the menu's search and the form messages
src/i18n/       dictionary.ts, every string in both languages
src/site/       routes.ts (every address), the route table, the page frame, head links, sitemap
src/styles/     tokens.scss holds the colours, type and spacing; the other files build on it
public/assets/  dish photos as WebP (products in the API still name a .png, and
                src/utils/images.js maps the name)
                public/assets/food/SOURCES.md names the author, licence and source of every photo
public/theme-init.js  puts the saved theme on the page before the first paint
server/         the API: app.js (routes), auth.js (Clerk kit), data.js (queries),
                cipher.js (encryption of contact details), rateLimit.js (how often one may ask),
                orderStates.js (the states of an order), payments.js (the payment provider),
                stripe.js, checkout.js and sweep.js (payment on Stripe's page),
                db.js (schema), rules.js (what a typed value must look like), validate.js (request bodies),
               retention.js (what is deleted after 12 months), index.js (start), and its own package.json and lock file: what the API image installs.
               The site imports rules.js too, so a form and the API refuse the same values
server/seed/    products.json (the menu) and demo-people.json (the demo sign-in)
e2e/            the browser tests, and what starts the site and the API they walk
```

The page carries no inline script and no inline event handler, because the
edge's Content-Security-Policy would block them: scripts come from the site's own
files and Clerk's hosts, and the theme script is a file
(`public/theme-init.js`, loaded in `index.html` before the application). A test
(`src/site/noInlineScript.test.ts`) fails when an inline script returns.

The look follows the portfolio's system: Schibsted Grotesk (bundled, no font
request leaves the server), the same colour roles, pill buttons, hairline rules
and one motion curve. The colours are Drone Delights' own: coral and peach on
cream, with a sun yellow, and a dark theme that keeps them.

## Sign-in

Sign-in goes through Clerk and nothing else. The app has no login form of its own
and the API keeps no password. The integration is the shared kit's: one contract
for how a session token is checked and how a Clerk user maps onto the app's own
user row (`docs/CONTRACT.md` in the kit).

- **Browser.** `src/auth/AuthProvider.jsx` mounts the `AppAuthProvider` of
  `@konrad-dahl/clerk-kit/react`, which is what loads Clerk's script, only on the
  login page and for a browser that is signed in: one with Clerk's
  `__client_uat` cookie above 0 or a `__session` cookie (`src/auth/session.js`).
  Anyone else gets a signed-out auth object and no request to Clerk. Pages read
  it with `useAppAuth` from `src/auth/appAuth.js`, not from the kit. Once Clerk
  is loaded it stays until the next full page load. When Clerk has not answered
  in 10 seconds (blocked, or down), the login, checkout, account and
  confirmation pages say that sign-in is not available, with a button to try
  again (`src/auth/useSignInStalled.js`). The header ends in a "Sign
  in" link to the login page when signed out, and in Clerk's avatar menu (the
  kit's `AccountControl`) when signed in.
  `src/styles/tokens.scss` sets the seven `--account-*` colours from the site's
  palette in the light and the dark theme. Clerk's widgets read Swedish on the
  Swedish pages.
- **The login page.** `/login` and `/en/login` host Clerk's own `SignIn`.
  The checkout is open to everybody: a visitor sees the order, the total and how it is paid, and only the last button
  asks for the sign-in. The login page then leads back to the checkout, with the cart whole and what was typed there
  still in the form: it is kept in the tab's own storage (`src/utils/checkoutDraft.js`) and taken out once the signed-in
  checkout has it. An address typed there is never mixed with the saved one. The profile sends an anonymous visitor to
  the login page at once and gets the visitor back afterwards. When Clerk has a session the API refused to link (see below), the
  page says so and offers a sign-out, where Clerk's SignIn would send the visitor
  straight back in a loop.
- **API.** The kit's Node part, `createNodeAuth` from
  `@konrad-dahl/clerk-kit/node`, reads the session token from
  `Authorization: Bearer` or the `__session` cookie (Bearer first), verifies it
  against the Clerk instance's key set, and maps the Clerk user onto a row of the
  `users` table by Clerk id, then by verified e-mail (a row that holds another
  Clerk id is relinked only when Clerk says that user is gone, otherwise
  refused). Signing in writes no new row: until a person saves their delivery
  details or places an order, the API answers with the e-mail and name Clerk
  holds and empty delivery fields, and keeps Clerk's answer in memory for a
  minute. Every call to Clerk goes through the kit, with a timeout: the key set,
  the profile of a person with no row, and the deletion of a Clerk user.
  `server/auth.js` holds what is the project's own: the view of the `users` table
  the kit needs (its `create` holds the new person back from the table) and the
  demo people.

### Variables

| Variable | Where | Meaning |
|---|---|---|
| `VITE_CLERK_PUBLISHABLE_KEY` | build | the publishable key, baked into the bundle; required unless `VITE_AUTH_MODE=demo` |
| `VITE_AUTH_MODE` | build | `demo` builds the demo sign-in; anything else is Clerk |
| `VITE_API_URL` | build | the API prefix, `/api` by default |
| `CLERK_PUBLISHABLE_KEY` | API | the publishable key; the Clerk instance's address is decoded from it |
| `CLERK_SECRET_KEY` | API | the secret key; the profile call and the account deletion use it; required in production |
| `AUTH_ALLOWED_ORIGINS` | API | comma-separated origins a session token may name in `azp`; required in production |
| `AUTH_MODE` | API | `clerk` (default) or `demo` |
| `DATA_KEY` | API | 32 random bytes in base64 (`openssl rand -base64 32`), which encrypt the contact details in the database; required in production, see "Contact details at rest" |
| `AUTH_DEMO_IN_PRODUCTION` | API | `yes` lets a production process run in demo mode |
| `NODE_ENV` | API | `production` makes the API refuse to start without the keys, `DATA_KEY` and the origin list |
| `STRIPE_SECRET_KEY` | API | a Stripe **test** key (`sk_test_…` or `rk_test_…`); with the next one it moves payment to Stripe's page |
| `STRIPE_WEBHOOK_SECRET` | API | the signing secret (`whsec_…`) of the webhook endpoint |
| `SITE_URL` | API | where Stripe sends the customer back to; the first of `AUTH_ALLOWED_ORIGINS` when left out |
| `PORT`, `HOST` | API | `3001` and `0.0.0.0` |
| `DATA_DIR` | API | the folder of the database file `drone-delights.db`, `/data` by default |
| `API_PROXY_TARGET` | dev | where `npm run dev` and `npm run preview` forward `/api`, `http://127.0.0.1:3001` by default |

No secret is in the repository: the keys come from the environment at build and
run time. A process that is missing something it needs stops at start with a
message.

### Demo mode

`AUTH_MODE=demo` turns Clerk off for the API: no token check and no call to
Clerk. The identity comes from the `X-Demo-User` header or the `demo_user`
cookie, which holds the e-mail of one of the three people in
`server/seed/demo-people.json`; any other value is anonymous. The three are
written into the table at start; one who deletes their data has no row until they
save or order again, like anyone new. A demo build of the
front end (`VITE_AUTH_MODE=demo`) lists those people on the login page and in the
header. A production process (`NODE_ENV=production`) refuses to start in demo
mode unless `AUTH_DEMO_IN_PRODUCTION=yes` is set too. Demo mode exists for
previews and tests.

### The API

Every route lives under `/api`. Anything else answers 404.

| Route | Who | What |
|---|---|---|
| `GET /api/products`, `GET /api/products/:id` | anyone | the menu; any other method on `/api/products` answers 405 |
| `GET /api/health` | anyone | the process is up and reads its database, 503 when it cannot; with Stripe's keys it also says `payments: "stripe"` |
| `GET /api/health/auth` | anyone | whether the Clerk instance's key set is reachable (the kit's `clerkReachable`); 503 when it is not |
| `GET /api/users/me` | signed in | the person's id, e-mail, display name and delivery details (the kit's `meUrl`); writes nothing, and a person with no row has `id: null` and empty delivery fields |
| `PUT /api/users/me` | signed in | updates the delivery details (`fullName`, `phone`, `streetAddress`, `apartment`, `postalCode`, `city`); unknown fields and values that break the rules in `server/rules.js` answer 400, fields that are left out keep their value; the first one makes the person's row |
| `DELETE /api/users/me/data` | signed in | deletes this site's orders and user row in one transaction; the Clerk user stays and Clerk is not asked to delete anything |
| `DELETE /api/users/me` | signed in | the same, then deletes the Clerk user, the sign-in shared with TheCord, Volonto and Dial-In; a Clerk failure answers 502 and the person, still signed in, can repeat it |
| `GET /api/users/me/export` | signed in | everything held about the person as one JSON download, each order with its recorded states and its payments |
| `GET /api/orders`, `GET /api/orders/:id` | signed in | the person's own orders, each with its `state`, its `steps` (every state so far and when) and `expired` (not paid, and the time to pay has run out); `:id` is the order's uuid or its number, and another person's order answers 404 |
| `POST /api/orders` | signed in | places an order; the first one makes the person's row |
| `POST /api/orders/:id/pay` | signed in | with Stripe's keys only: the payment page of an unpaid order that is already placed, `{ lang? }`; writes no order |
| `POST /api/orders/:id/cancel` | signed in | with Stripe's keys only: cancels the person's own order, refunding a paid one |
| `POST /api/stripe/webhook` | Stripe | with Stripe's keys only: no session, the signature over the raw body lets it in |

One address gets 300 requests a minute and one signed-in person 120 (`server/rateLimit.js`); past that the answer is
`429 too_many_requests` with a `Retry-After` header. Every request counts against its address, the last one in
`X-Forwarded-For` as the reverse proxy writes it (an IPv6 address by its first four groups), and a signed-in request
against its person too. The counts are kept in memory and start over every minute.

An anonymous caller on any route but the menu and the health checks gets `401`
with no detail, except on Stripe's webhook, which takes no session and answers
`400` to a bad signature. A signed-in person's id always comes from the session
and never from a request body.

`POST /api/orders` takes `{ items: [{ productId, quantity }], delivery: {...},
payment, deliveryNote?, lang? }`. With Stripe's keys `payment` is `{ method: "stripe" }` and no card or Swish detail is
taken; without them it is `{ method: "card", cardLast4: "1234" }` or `{ method: "swish", swishPhone }`. `lang` is `sv` or
`en`, Swedish when left out. The server looks every dish up in its own
table, snapshots the name in that language and the price, works out the total and stamps the time and a public uuid. A price,
name or total in a request is ignored; any other field the API does not know is
refused with 400, and so is every card detail the chosen method does not take. The
checkout also sends `expectedTotal`, the total it showed. It is never charged:
when a new order would cost something else, the answer is `409 price_changed`,
nothing is written, and the checkout shows the menu's prices of now.

The order is written as `awaiting_payment` and then handed to the payment
provider. The answer is the order with the `state` that payment left it in: with
the simulation that is `paid`. With Stripe's keys the body is different, see
"Payment through Stripe" below.

An `Idempotency-Key` header (16 to 64 letters, digits or hyphens) places an order
once however often it is sent: the first request answers 201, and every later one
with the same person and key answers 200 with that order and writes nothing. A
key sent again with other dishes or quantities answers `422 key_reused`. The
checkout keeps one key for one basket to one address until the cart is cleared,
so a lost answer, a reload or a second press does not order twice, also when the
note or the card digits are typed differently the second time. A changed basket
or address gets a new key. With Stripe's keys the server is done with a key once its order
is paid, so the same basket sent after that is a new order.

When the API does not answer (no connection, nothing within ten seconds, or a
5xx that is not its own `server_error`), the checkout says in the page's language
that ordering is down.
Request bodies stop at 16 KB (Stripe's webhook at 256 KB), one account holds at most 100 orders, and each
request writes one log line with no body, query string or token in it. A health check that goes well writes none:
the container asks every half minute. An unexpected error writes a line of its own with its name, its message
(addresses, numbers and keys left out) and where it was thrown.

### Order states and payments

`server/orderStates.js` holds the states of an order and the table of steps
allowed between them. A step that is not in the table is refused and records
nothing.

| From | To |
|---|---|
| `awaiting_payment` | `paid`, `payment_failed`, `cancelled` |
| `payment_failed` | `awaiting_payment`, `cancelled` |
| `paid` | `preparing`, `refunded` |
| `preparing` | `in_flight`, `refunded` |
| `in_flight` | `delivered`, `refunded` |
| `delivered` | `refunded` |
| `refunded` | `refund_failed` |
| `cancelled`, `refund_failed` | none |

An order can be cancelled only before it is paid; a paid order that is taken back
is refunded. `preparing`, `in_flight` and `delivered` are never recorded: a paid
order reaches them 1, 10 and 25 minutes after payment, worked out when the order
is read, so no job moves orders along. An order is cancelled or refunded only with
payment through Stripe.

The confirmation and the account page show the steps of an order with their times, and move with it: while an order can
still change they ask the API again, after 2 seconds at first and then slower and slower, down to every 30 seconds
(`src/utils/keepAsking.js`). A hidden tab asks nothing and asks at once when it is seen again, and the asking stops when
nothing can change any more. An answer that was on its way while an order was cancelled is not used, so it cannot bring
the order back (`src/utils/latestAnswers.js`).

The payment provider is one small interface in `server/payments.js`: a name, and
`start(order)`, which answers `succeeded`, `failed` or `pending` with the
provider's reference. Each payment is a row of its own, and the first two move
the order to `paid` or `payment_failed`. The simulation provider succeeds at once
and takes no money; it needs no setting and is what the API uses when it has no
Stripe keys.

### Payment through Stripe

With `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` set, the customer pays on
Stripe's own page (Checkout), in SEK, with card, and with Swish once Stripe has approved it for the account. No card number reaches
this server. Only test keys are accepted: the API does not start with a live one,
with one key without the other, or without an address to send the customer back
to.

- **Ordering.** `POST /api/orders` takes `payment: { method: "stripe" }` and
  `lang: "sv" | "en"`, and no card or Swish detail. The answer holds
  `checkoutUrl`, the payment page, which stays open for an hour. The same
  `Idempotency-Key` gets the same page, or a new one once it has closed; it is
  `null` when there is nothing to pay. The browser keeps the cart until the order
  is paid, and empties it on the confirmation only after it has left for the
  payment page with that cart.
- **Paying later.** An order that waits for its payment, or whose payment failed, has "Pay now" on the account page
  (`POST /api/orders/:id/pay`). It opens the payment page of that same order: the open one, or a new one when the last
  has failed. One order is handled at a time, so two clicks, two tabs or a retry get the same page, and an order never
  has two pages that can be paid. `checkoutUrl` is `null` when it is paid or cancelled, or while Stripe is still at work
  on the payment. Once Stripe has said that it was not paid and the hour is over the order is `expired`: the answer is
  `409 payment_expired`, and the pages say that the time has run out. The checkout can still open it again, when the
  same basket is sent with the same key.
- **Who says it is paid.** The signed webhook, and the sweep below. The signature
  is checked against the bytes as they arrived, a message older than five minutes
  is refused, each event id is taken once, and an amount that is not the order's
  is not counted. Coming back from the payment page changes nothing: the page
  reads the order and says what it is.
- **The endpoint.** In Stripe it is `https://<site>/api/stripe/webhook`, with the
  events `checkout.session.completed`,
  `checkout.session.async_payment_succeeded`,
  `checkout.session.async_payment_failed`, `checkout.session.expired`,
  `refund.failed` and `refund.updated`. The API must be able to reach `api.stripe.com`.
- **The API version.** Every call names the version of Stripe's API the code is written for (`API_VERSION` in
  `server/stripe.js`), so a change at Stripe does not reach the shop by itself. A new version is tried against a
  real sandbox first: the stub answers what it was written to answer.
- **The daily check** (`node server/stripe-check.js`, in the API's container) opens a payment page in the real sandbox
  with the shop's own code, reads it back and closes it, so a change at Stripe is noticed before a customer meets it.
  It runs where the key already is, and no key is kept at GitHub.
- **Kronor only.** Stripe can show a visitor abroad the price in their own currency; the code switches that off, because
  an order counts as paid only when the amount is the order's.
- **Swish.** Stripe gives Swish to an account on request, also in a sandbox. The code asks for card and Swish and
  Stripe leaves out what the account does not have. The site's texts name card only; they gain Swish when it shows.
- **The sweep** (`server/sweep.js`) asks Stripe about every payment that has been
  silent for ten minutes, at start and every ten minutes.
- **Cancelling.** Until the drone takes off, the account page cancels an order that has not expired.
  An unpaid one has its payment page closed first; a paid one is refunded in
  full. A refund that Stripe has accepted marks the order `refunded`, also while
  it is still on its way. One that fails afterwards is written as a failed
  payment row and logged, and the order becomes `refund_failed`: the customer is
  told, and the money is sent back by hand. A failure that Stripe tells of before
  the refund is written down, or after the answer to the refund was lost, is
  written too (the refund carries the order's uuid), and the order stays paid.
- Deleting a person's data closes their open payment pages first. It refunds
  nothing.

The tests run against a stub of `api.stripe.com` (`stripeStub` in
`server/test-helpers.js`), so they need no key and no network.

### What is stored

`server/db.js` holds the schema, as an ordered list of numbered steps
(`MIGRATIONS`). `PRAGMA user_version` in the database file says how many it has
had; a start runs the rest, each in its own transaction, so a step that fails
leaves the database as the step before left it and the API does not start. A
change to the tables is a new step at the end of the list. A database with a
higher number than the code knows is refused.

- **users:** the Clerk id, the e-mail, a keyed hash of the e-mail that the row is
  found by, the display name, the six delivery fields and the time the row was
  made. A row is made at the first saved profile or order.
- **orders and order_items:** the order's uuid, the person's id, the time, the
  delivery details as they were at the time, the note, the payment method
  (`card` with the last four digits, `swish` with the Swish number, or `stripe`
  with neither), the total, each dish with
  its name (in the language it was bought in), price and quantity, and the key the
  order was sent with.
- **order_events:** each state an order has been recorded in, and when.
- **payments:** one row for each payment of an order: the provider, the method,
  the amount, whether it succeeded or was refunded, the provider's reference
  (none for the simulation; Stripe's session or refund) and the time. Orders from
  before these two tables are recorded as paid by the simulation when they were
  placed. With Stripe the method of an order and its payments is `stripe`: card
  or Swish is chosen there, and nothing about either is kept here.
- **webhook_events:** the id, type and time of each message taken from Stripe.
- **products:** the menu, from `server/seed/products.json`, each dish with its
  name and description in English (`name`, `description`) and Swedish (`nameSv`,
  `descriptionSv`). A start writes it only when the file's content has changed, and
  takes out the dishes the file no longer holds. They are then neither shown nor
  sold, and orders keep their own copy of name and price. The cart and the
  checkout drop such a dish from a stored cart, and give the others the menu's
  price of now, and say so.
- **meta:** the hash of the menu last written.

Orders are kept for 12 months. When the API starts, and once a day after that,
`server/retention.js` deletes every older order with its dishes, states and
payments, every webhook event id of that age, and every user
row made more than 12 months ago that has no order left.

### Contact details at rest

The e-mail, the display name, the delivery fields of a person and of an order,
the delivery note and the Swish number are each encrypted with AES-256-GCM
(`server/cipher.js`) before they are written. The key is `DATA_KEY`. It is not in
the database, the image or the repository, and **without it those columns cannot
be read by anyone**: keep a copy of it somewhere other than the server. A start
with another key than the database was encrypted with is refused. Outside
production an API with no `DATA_KEY` makes one in `DATA_DIR/data.key`, which
keeps development simple and protects nothing.

The first start on a database from before this encrypts it, in one step of the
schema, and rewrites the file so that no earlier value is left in it. Before that
it writes a copy of the whole database, encrypted with the same key, to
`drone-delights.db.before-encryption.enc` beside it. The retention job removes the
copy after seven days. To go back to the code from before, stop the API, restore
the copy to a new file with
`DATA_KEY=... node server/restore-backup.js <copy.enc> <new.db>`, and put that
file in the database's place, without the `-wal` and `-shm` files. The older code
does not start on an encrypted database.

Backups made before the upgrade still hold the contact details readable until
they expire.

### Privacy

- The text of the privacy page (`/integritet`, `/en/privacy`) lives in
  `src/site/privacy.ts` and changes when what is stored changes.
- The `users` table has no password column. Sign-in belongs to Clerk, so the
  project never sees a password.
- With Stripe's keys the privacy page has a section about Stripe
  (`stripeSection` in `src/site/privacy.ts`).
- No full card number, expiry date or CVC exists in this project. With Stripe's
  keys the checkout asks for no card or Swish detail: the customer types it on
  Stripe's page. Without them it asks for the last four digits of a card, of which
  nothing else is sent, or for a Swish number. The API rejects any other card
  field, and no database column or log line could hold one. The checkout says in
  both languages that it is a demo and that no real money is taken.
- What a visitor types into the checkout before signing in stays in that tab until the signed-in checkout has it or the
  tab is closed. It reaches the API only with an order.
- The profile page shows what the site keeps, offers the download of it and says
  that the sign-in is shared with TheCord, Volonto and Dial-In. It has two
  deletions, each behind a confirmation. "Delete my data here" removes the orders
  and the user row and signs out; the sign-in stays. "Delete my shared sign-in
  too" also removes the Clerk user, so the e-mail address and name leave Clerk and
  the person is signed out of all four.
- The API holds only what is listed above. It calls Clerk for the instance's key
  set, for the e-mail and name of a signed-in person with no row, and for the
  deletion of a Clerk user, and with Stripe's keys it calls `api.stripe.com`; the
  browser talks to Clerk's own address for the sign-in widgets, on the login
  page and while signed in.

## Language

The language is in the address: Swedish at the root, English under `/en`. The
home page is `/` and `/en`, and every app page keeps its slug in both
languages (`/menu` and `/en/menu`, then `cart`, `checkout`, `confirmation`,
`login` and `profile`). The app's pages are functional addresses that order and
confirmation links rely on, so they keep one slug in both languages. The privacy
page is a text page and has a slug of its own in each: `/integritet` and
`/en/privacy`.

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
- `src/site/LangRoot.tsx` wraps every page: it sets `<html lang>`, writes the
  canonical and hreflang links (`en-GB`, `sv-SE`, and `x-default` pointing at
  Swedish) and gives the sign-in provider the language, so Clerk's widgets match
  the page. The build writes `sitemap.xml` with the same alternates for the home,
  menu and privacy pages, and `public/robots.txt` points at it.
- `src/site/pageHead.ts` holds what a shared link shows: the page's title, its description and the picture of its
  language (`public/share-sv.jpg`, `public/share-en.jpg`). A link preview runs no script, so the build writes one HTML
  file for every address in `routes.ts` (`menu.html`, `en/menu.html` and so on), and nginx serves the file of the
  address. The home, menu and privacy pages have a description of their own.
- An unknown address answers with status 404 and a page with English text first and Swedish below. An address with a
  trailing slash leads to the one without it.

Dish names and descriptions come from the menu in both languages
(`src/utils/dishText.js` picks one). An order keeps the names it was bought with,
so an order placed on the English pages reads English on the Swedish ones too.

No language library, no detection and no stored language: the visitor gets the
language of the address they opened.

## Running locally

Node 22.13 or newer.

```bash
npm install
npm run api:demo    # the API in demo mode on 127.0.0.1:3001, on a temporary data folder
npm run dev:demo    # the application on :5173 with the demo sign-in; /api goes to the API
```

The one install at the root serves both the site and the API. The API also has
`server/package.json` and `server/package-lock.json`, which only its image
installs. The Clerk kit is named in both, so a new kit version goes into both and
both lock files; a test fails while they differ.

Open the site, press "Sign in" (or go to checkout) and continue as one of the
demo people. `PORT=3002 npm run api:demo` picks another port; then start the
application with `API_PROXY_TARGET=http://127.0.0.1:3002 npm run dev:demo`.

- `npm run server` starts the API with the environment it is given. On a
  development machine that means a writable folder, for instance
  `AUTH_MODE=demo DATA_DIR=./.data npm run server`.
- Without `DATA_KEY` a development API makes a key in its data folder, so these
  commands need none.
- A real Clerk sign-in needs the instance's keys: the API with
  `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`, the application with
  `VITE_CLERK_PUBLISHABLE_KEY` (`npm run dev`).
- `npm test` runs the Vitest tests. Front end: address helpers, dictionary
  parity, head links, sitemap, route table, the cookies that count as signed
  in, the menu's search, the order body and its key, what the checkout keeps through a sign-in, the pace of the asking,
  which failures mean that ordering is down, the delivery checks and that the forms and the API judge a value alike, and a scan that finds no trace of the old login in `src/`. API
  (`server/*.test.js`): the routes and their status codes, the 401 on every
  route that needs a person, the isolation of one person's data from another's,
  server-side totals, every allowed step of an order and every refused one, the
  states that follow payment, the payment rows, rejected card numbers, the data download, both deletions
  (with a stubbed Clerk, the 502 path included), no row until a save or an order, both sign-in modes with the
  kit's own token vectors, the start guards of the process, the schema steps
  (against a stored copy of the schema from before them,
  `server/fixtures/schema-v0.sql`), the menu seed, the retention job, and
  payment through Stripe: the session, the webhook, the sweep, paying for a placed order (one page and one order for two
  clicks, two tabs and a retry, and none once it has expired), cancelling and
  refunding, that contact details cannot be read in the database file, the
  upgrade of a database from before that, and both request limits.
- `npm run typecheck` checks the site and the API in one run, TypeScript and JavaScript alike (`checkJs`, with the
  types in JSDoc), so the site reads an order or a dish with the types the API's code gives it. `npm run lint` runs
  ESLint.

The application reads the API prefix from `VITE_API_URL`; in production it is
`/api`.

### The browser tests

```bash
npx playwright-core install firefox   # once: the browser it drives
npm run test:e2e
```

Each builds the site, serves it with `vite preview`, starts the API of
`npm run api:demo` behind it, both on free ports, and stops them when it is
done. `e2e/clerkLoading.test.ts` builds the Clerk sign-in with a key of no real
instance and records every request: a visitor who is not signed in loads nothing
from Clerk outside the login page, the checkout included, the header's "Sign in" link leads there, and
a signed-in cookie loads Clerk on the other pages, and with Clerk's script
stopped the pages say that sign-in is not available. `e2e/checkout.test.ts` builds
demo mode. In Swedish (paying by Swish) and in English (by card) it walks the menu,
the cart, the checkout, the sign-in, the confirmation, the data download and both
deletions; it loses the answer to an order and checks that sending it
again places no second one; then it stops the API and checks that the checkout
says ordering is down, and that the pages say what failed, keep the cart and let
nobody past the sign-in. The same file walks the menu's search, categories,
sorting, favourites and dish sheet, the cart's remove and clear, and what the
checkout does when an order is refused. It fails on an uncaught
error, a server error while the API runs, or a request that leaves the site.
`e2e/stripe.test.ts` runs the API with the stubbed Stripe: it leaves for the
payment page and comes back, sees the page turn to paid by itself after the webhook, and cancels a paid order. It pays an
unpaid order from the account page with a double click and from two tabs, lets one expire, and holds back an answer until
the order has been cancelled.
`E2E_BROWSER_PATH` points it at another Firefox build.

## Deployment

Two containers on one isolated network: the built site served by nginx, and the
API with a persistent volume at `/data`, so orders and people survive a redeploy.

- **Site image** (`Dockerfile.deploy`): `VITE_CLERK_PUBLISHABLE_KEY` and
  `VITE_AUTH_MODE` come in as build arguments, and a build with no key stops.
  `npm audit --omit=dev --audit-level=high` runs before the build, so a
  vulnerable tree does not become an image.
- **API image** (`Dockerfile.api`): `node:22-alpine`, built from `server/` alone.
  It holds the server's code and what `server/package.json` names (the Clerk kit,
  which brings `jose`), installed in a stage of its own behind the same audit
  gate. It runs as the `node` user and starts `node server/index.js`. The container needs `NODE_ENV=production`,
  `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `DATA_KEY` and
  `AUTH_ALLOWED_ORIGINS` (the site's own origin) in its environment, and the
  volume mounted at `/data`. `DATA_KEY` has to be in the API's environment before
  this code is deployed: without it the API does not start.
  The container reaches Clerk's Frontend API and `api.clerk.com` over the
  network, and `api.stripe.com` when it has Stripe's keys. The deployment also
  passes `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `SITE_URL` to the API,
  each only when it is set.
- **Proxy.** The reverse proxy forwards `/api/*` to the API container on
  port 3001 with the `/api` prefix kept.

Push to `main` → CI lints, type-checks, tests, walks the shop in a browser and
builds, then builds the API image, asks it for the health check and the menu and
holds it under 250 MB, then builds the site image and asks it for a page → the
deploy workflow rebuilds on my server. Both images are rebuilt on every push and both
containers are replaced; the data lives on the volume at `/data`, so a
deployment never resets it.
