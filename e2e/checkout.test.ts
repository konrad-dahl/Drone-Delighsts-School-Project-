// A visitor's way through the shop in a real browser, against the demo API: menu, cart, sign-in, checkout,
// confirmation, data download and both deletions, in both languages, an order whose answer is lost, and the same pages
// with the API stopped.
// Every label comes from the dictionary and every address from routes.ts.
//
// The browser is Playwright's Firefox (`npx playwright-core install firefox`); E2E_BROWSER_PATH names another build.
import { readFile } from "node:fs/promises";
import { firefox, type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import people from "../server/seed/demo-people.json";
import products from "../server/seed/products.json";
import { dictionary, type Lang } from "../src/i18n/dictionary";
import { routes } from "../src/site/routes";
import { startStack } from "./stack";

const [jane, lars, maya] = people;
const burger = products.find((p) => p.name === "Classic Burger")!;
const coffee = products.find((p) => p.name === "Fresh Brewed Coffee")!;
const total = 2 * burger.price + coffee.price;

const delivery = {
  fullName: "Jane Drone",
  streetAddress: "Flygvägen 42",
  apartment: "3B",
  city: "Stockholm",
  postalCode: "112 23",
  phone: "0731430121",
};
const note = "Ring twice";

let stack: Awaited<ReturnType<typeof startStack>>;
let browser: Browser;
let context: BrowserContext;
/** What no page may do: throw, ask anything outside the site, or (while the API runs) get a server error. */
let problems: string[];
let apiRuns = true;

beforeAll(async () => {
  stack = await startStack();
  browser = await firefox.launch({ executablePath: process.env.E2E_BROWSER_PATH || undefined });
});

afterAll(async () => {
  await browser?.close();
  await stack?.close();
});

afterEach(async () => {
  await context?.close();
});

/** A visitor with an empty browser. */
async function visit(): Promise<Page> {
  problems = [];
  context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(10_000);
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(`${stack.origin}/`)) return route.continue();
    problems.push(`a request outside the site: ${url}`);
    return route.abort();
  });
  context.on("page", watch);
  return context.newPage();
}

function watch(page: Page) {
  page.on("pageerror", (error) => problems.push(`uncaught on ${page.url()}: ${error.message}`));
  page.on("response", (response) => {
    if (apiRuns && response.status() >= 500) problems.push(`${response.status()} from ${response.url()}`);
  });
}

/** The page's own pieces, in one language. */
function shop(page: Page, lang: Lang) {
  const t = dictionary[lang];
  const r = routes[lang];
  const burgerName = lang === "sv" ? burger.nameSv : burger.name;
  const coffeeName = lang === "sv" ? coffee.nameSv : coffee.name;

  const text = (value: string) => page.getByText(value, { exact: true }).waitFor();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (label: string) => page.getByLabel(label, { exact: true });
  const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
  const at = async (path: string) => {
    await page.waitForURL(`${stack.origin}${path}`);
    await page.locator(`html[lang="${lang}"]`).waitFor({ state: "attached" });
  };
  const open = async (path: string) => {
    await page.goto(`${stack.origin}${path}`);
    await page.locator(`html[lang="${lang}"]`).waitFor({ state: "attached" });
  };
  const inCart = (count: number) => page.locator(".cart-count").getByText(String(count), { exact: true }).waitFor();
  const cartTotal = (sum: number) => page.locator(".summary-total").getByText(t.price(sum), { exact: true }).waitFor();

  /** Two burgers and a coffee, chosen in each dish's sheet. */
  /** The dish's own button: its heart carries the name too. */
  const dish = (name: string) => page.locator(".dish-open").filter({ hasText: name });

  async function fillCart() {
    await open(r.menu);
    await heading(t.header.menu);
    await text(t.menu.count(products.length));
    const sheet = page.getByRole("dialog");
    await dish(burgerName).click();
    await sheet.getByRole("button", { name: t.cart.increaseQuantity(burgerName) }).click();
    await sheet.getByRole("button", { name: t.menu.addToCart(2) }).click();
    await dish(coffeeName).click();
    await sheet.getByRole("button", { name: t.menu.addToCart(1) }).click();
    await inCart(3);
  }

  /** From the header's cart to the checkout, which asks an anonymous visitor to sign in first. */
  async function checkOutAs(name: string) {
    await page.getByRole("link", { name: t.header.viewCartAria }).click();
    await at(r.cart);
    await heading(t.cart.inCartTitle);
    await cartTotal(total);
    const coffeeLine = page.getByRole("listitem").filter({ hasText: coffeeName });
    await coffeeLine.getByRole("button", { name: t.cart.increaseQuantity(coffeeName) }).click();
    await cartTotal(total + coffee.price);
    await coffeeLine.getByRole("button", { name: t.cart.decreaseQuantity(coffeeName) }).click();
    await cartTotal(total);
    await page.getByRole("link", { name: t.cart.proceedToCheckout }).click();

    await at(r.login);
    await heading(t.auth.loginTitle);
    await text(t.auth.loginLedeCheckout);
    await button(t.auth.demoContinueAs(name)).click();
    await at(r.checkout);
    await heading(t.checkout.title);
  }

  return { t, r, burgerName, text, button, field, heading, at, open, inCart, cartTotal, fillCart, checkOutAs };
}

describe.each([
  { lang: "sv" as const, method: "swish" as const },
  { lang: "en" as const, method: "card" as const },
])("the shop in $lang, paying by $method", ({ lang, method }) => {
  it("takes an order from the menu to the confirmation, hands over the data and deletes it", async () => {
    const page = await visit();
    const { t, r, burgerName, text, button, field, heading, at, fillCart, checkOutAs } = shop(page, lang);

    await fillCart();
    await checkOutAs(jane.name);

    // An empty form says what is missing and places nothing.
    await button(t.checkout.placeOrder).click();
    await text(t.validation.fullNameRequired);
    await text(t.validation.streetRequired);
    await text(t.validation.cityRequired);

    await field(t.checkout.fullName).fill(delivery.fullName);
    await field(t.checkout.streetAddress).fill(delivery.streetAddress);
    await field(t.checkout.apartmentLabel).fill(delivery.apartment);
    await field(t.checkout.city).fill(delivery.city);
    await field(t.checkout.postalCode).fill(delivery.postalCode);
    await field(t.checkout.phoneNumber).fill(delivery.phone);
    await field(t.checkout.notes).fill(note);
    if (method === "card") {
      await field(t.checkout.cardLast4).fill("4242");
    } else {
      // The visitor presses the label: it covers the radio button.
      await page.getByRole("radiogroup").getByText(t.checkout.swish, { exact: true }).click();
      expect(await page.getByRole("radio", { name: t.checkout.swish }).isChecked()).toBe(true);
      expect(await field(t.checkout.swishPhone).inputValue()).toBe(delivery.phone);
    }
    await button(t.checkout.placeOrder).click();

    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);
    const number = (await page.locator(".order-number-value").innerText()).replace(/\s/g, "");
    expect(number).toMatch(/^#\d{4,}$/);
    await text(delivery.fullName);
    await page.locator(".confirmation-total").getByText(t.price(total), { exact: true }).waitFor();
    if (method === "card") await text(t.confirmation.cardEndingLabel("4242"));
    else await page.getByText(`${t.confirmation.swishPhoneLabel} ${delivery.phone}`).waitFor();
    await text(t.confirmation.demoNote);
    expect(await page.locator(".cart-count").count()).toBe(0);

    await page.getByRole("link", { name: t.confirmation.viewOrders }).click();
    await at(r.profile);
    await heading(t.profile.title);
    expect(await field(t.profile.fullName).inputValue()).toBe(delivery.fullName);
    await button(t.profile.showOrderHistory).click();
    const order = page.locator(".order-entry");
    await order.getByText(burgerName, { exact: true }).waitFor();
    await order.getByText(t.price(total), { exact: true }).waitFor();
    await order.locator(".order-state").getByText(t.profile.states.paid).waitFor();
    expect((await order.locator(".order-number-value").innerText()).replace(/\s/g, "")).toBe(number);

    const [download] = await Promise.all([page.waitForEvent("download"), button(t.profile.download).click()]);
    expect(download.suggestedFilename()).toBe("drone-delights-data.json");
    const data = JSON.parse(await readFile(await download.path(), "utf8"));
    expect(data.account).toMatchObject({ email: jane.email, delivery });
    expect(data.orders).toHaveLength(1);
    expect(data.orders[0]).toMatchObject({
      total,
      deliveryNote: note,
      payment: method === "card" ? { method, cardLast4: "4242" } : { method, swishPhone: delivery.phone },
    });

    const dialog = page.getByRole("dialog", { name: t.profile.deleteDataTitle });
    await text(t.profile.sharedSignInText);
    await button(t.profile.deleteDataButton).click();
    await dialog.getByRole("button", { name: t.profile.deleteCancel }).click();
    await dialog.waitFor({ state: "hidden" });
    await button(t.profile.deleteDataButton).click();
    await dialog.getByRole("button", { name: t.profile.deleteDataConfirm }).click();
    await heading(t.profile.dataDeletedTitle);
    await text(t.profile.dataDeletedText);

    // The same person signs in again and finds nothing kept: they have no row, like anyone new.
    const signInAgain = async () => {
      await page.getByRole("link", { name: t.confirmation.goHome }).click();
      await at(r.home);
      await page.getByRole("link", { name: t.header.profileAria }).click();
      await at(r.login);
      await button(t.auth.demoContinueAs(jane.name)).click();
      await at(r.profile);
      await heading(t.profile.title);
    };
    await signInAgain();
    expect(await field(t.profile.fullName).inputValue()).toBe("");
    await button(t.profile.showOrderHistory).click();
    await text(t.profile.noOrders);

    // The first save makes the row, and the form that was saved stays on the page with its answer.
    for (const name of ["fullName", "streetAddress", "city", "postalCode"] as const) {
      await field(t.profile[name]).fill(delivery[name]);
    }
    await field(t.profile.phoneNumber).fill(delivery.phone);
    await button(t.profile.saveChanges).click();
    await text(t.profile.profileUpdated);

    const shared = page.getByRole("dialog", { name: t.profile.deleteSignInTitle });
    await button(t.profile.deleteSignInButton).click();
    await shared.getByRole("button", { name: t.profile.deleteSignInConfirm }).click();
    await heading(t.profile.deletedTitle);
    await text(t.profile.deletedText);

    // A first order from someone with no row: the checkout saves the details, which makes the row, then orders.
    await signInAgain();
    await fillCart();
    await page.getByRole("link", { name: t.header.viewCartAria }).click();
    await page.getByRole("link", { name: t.cart.proceedToCheckout }).click();
    await at(r.checkout);
    await field(t.checkout.fullName).fill(delivery.fullName);
    await field(t.checkout.streetAddress).fill(delivery.streetAddress);
    await field(t.checkout.city).fill(delivery.city);
    await field(t.checkout.postalCode).fill(delivery.postalCode);
    await field(t.checkout.phoneNumber).fill(delivery.phone);
    await field(t.checkout.cardLast4).fill("4242");
    await button(t.checkout.placeOrder).click();
    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);
    // The other language starts from the same person with nothing kept.
    expect((await page.request.delete(`${stack.origin}/api/users/me/data`)).ok()).toBe(true);

    expect(problems).toEqual([]);
  });
});

describe("an order whose answer is lost", () => {
  it("is placed once when the visitor reloads and sends it again", async () => {
    const page = await visit();
    const { t, r, text, button, field, heading, at, open, fillCart, checkOutAs } = shop(page, "en");
    await fillCart();
    // This person's profile is complete, so the form is filled in already.
    await checkOutAs(maya.name);
    await field(t.checkout.cardLast4).fill("4242");

    // The API gets the first order and writes it; its answer never reaches the page.
    let status = 0;
    await page.route(
      "**/api/orders",
      async (route) => {
        status = (await route.fetch()).status();
        await route.abort();
      },
      { times: 1 },
    );
    await button(t.checkout.placeOrder).click();
    await text(t.checkout.orderingDown);
    expect(status).toBe(201);

    // The page is loaded anew; only the card digits are typed again.
    await open(r.checkout);
    await heading(t.checkout.title);
    await field(t.checkout.cardLast4).fill("4242");
    await button(t.checkout.placeOrder).click();
    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);

    const orders = await (await page.request.get(`${stack.origin}/api/orders`)).json();
    expect(orders).toHaveLength(1);
    expect(problems).toEqual([]);
  });
});

// Last, because it stops the API for good.
describe("with the API stopped", () => {
  it("says that ordering is down and what else failed, keeps the cart and lets nobody past the sign-in", async () => {
    const page = await visit();
    const { t, r, text, button, field, heading, at, open, inCart, cartTotal, fillCart, checkOutAs } = shop(page, "sv");

    // A checkout and an account page that were open when the API stopped.
    await fillCart();
    await checkOutAs(lars.name);
    await field(t.checkout.cardLast4).fill("4242");
    const account = await context.newPage();
    const onAccount = shop(account, "sv");
    await onAccount.open(r.profile);
    await onAccount.heading(t.profile.title);

    apiRuns = false;
    await stack.stopApi();

    await button(t.checkout.placeOrder).click();
    await text(t.checkout.orderingDown);
    await at(r.checkout);
    await inCart(3);

    await onAccount.button(t.profile.download).click();
    await onAccount.text(t.profile.downloadFailed);
    for (const { open: openDialog, title, confirm, failed } of [
      { open: t.profile.deleteDataButton, title: t.profile.deleteDataTitle, confirm: t.profile.deleteDataConfirm, failed: t.profile.deleteDataFailed },
      { open: t.profile.deleteSignInButton, title: t.profile.deleteSignInTitle, confirm: t.profile.deleteSignInConfirm, failed: t.profile.deleteSignInFailed },
    ]) {
      await onAccount.button(openDialog).click();
      const dialog = account.getByRole("dialog", { name: title });
      await dialog.getByRole("button", { name: confirm }).click();
      await dialog.getByText(failed, { exact: true }).waitFor();
      await dialog.getByRole("button", { name: t.profile.deleteCancel }).click();
    }

    // Pages opened afterwards.
    await open(r.menu);
    await heading(t.header.menu);
    await text(t.menu.loadFailed);
    const english = shop(page, "en");
    await english.open(english.r.menu);
    await english.text(english.t.menu.loadFailed);

    await open(r.cart);
    await cartTotal(total);

    // A checkout opened now says that ordering is down, in the language of the page, and asks nobody to sign in.
    for (const lang of ["sv", "en"] as const) {
      const checkout = shop(page, lang);
      await checkout.open(checkout.r.checkout);
      await page.getByRole("alert").getByText(checkout.t.checkout.orderingDown, { exact: true }).waitFor();
      await checkout.at(checkout.r.checkout);
      expect(await page.getByRole("button", { name: checkout.t.checkout.placeOrder }).count()).toBe(0);
      await checkout.button(checkout.t.checkout.tryAgain).click();
      await checkout.text(checkout.t.checkout.orderingDown);
    }

    await open(r.profile);
    await at(r.login);
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith("/api/users/me")),
      button(t.auth.demoContinueAs(lars.name)).click(),
    ]);
    await heading(t.auth.loginTitle);
    await at(r.login);
    await open(r.confirmation);
    await at(r.login);
    await inCart(3);

    expect(problems).toEqual([]);
  });
});
