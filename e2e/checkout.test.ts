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

  /** From the header's cart to the checkout, which shows an anonymous visitor the order and then asks for a sign-in. */
  async function checkOutAs(name: string) {
    await page.getByRole("link", { name: new RegExp(`^${t.header.viewCartAria(0)}`) }).click();
    await at(r.cart);
    await heading(t.cart.inCartTitle);
    await cartTotal(total);
    const coffeeLine = page.getByRole("listitem").filter({ hasText: coffeeName });
    await coffeeLine.getByRole("button", { name: t.cart.increaseQuantity(coffeeName) }).click();
    await cartTotal(total + coffee.price);
    await coffeeLine.getByRole("button", { name: t.cart.decreaseQuantity(coffeeName) }).click();
    await cartTotal(total);
    await page.getByRole("link", { name: t.cart.proceedToCheckout }).click();

    await at(r.checkout);
    await heading(t.checkout.title);
    await cartTotal(total);
    await button(t.checkout.signIn).click();
    await at(r.login);
    await heading(t.auth.loginTitle);
    await text(t.auth.loginLedeCheckout);
    // Said before anyone is asked to sign in: that it is a demo, and what the same form does for somebody new.
    expect(await page.locator(".account-intro .demo-note").innerText()).toContain(t.auth.demoNote);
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
    expect(await page.locator(".confirmation-state").innerText()).toContain(t.profile.states.paid);
    await page.locator(".confirmation-total").getByText(t.price(total), { exact: true }).waitFor();
    if (method === "card") await text(t.confirmation.cardEndingLabel("4242"));
    else await page.getByText(`${t.confirmation.swishPhoneLabel} ${delivery.phone}`).waitFor();
    await text(t.confirmation.demoNote);
    expect(await page.locator(".cart-count").count()).toBe(0);

    await page.getByRole("link", { name: t.confirmation.viewOrders }).click();
    await at(r.profile);
    await heading(t.profile.title);
    expect(await field(t.profile.fullName).inputValue()).toBe(delivery.fullName);
    // The order is there as the page opens, above the delivery form.
    const order = page.locator(".order-entry");
    await order.getByText(burgerName, { exact: true }).waitFor();
    expect((await order.boundingBox())!.y).toBeLessThan((await field(t.profile.fullName).boundingBox())!.y);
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
    await page.getByRole("link", { name: new RegExp(`^${t.header.viewCartAria(0)}`) }).click();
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
    await field(t.checkout.notes).fill(note);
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

    // The page is loaded anew: the note is gone, and other card digits are typed.
    await open(r.checkout);
    await heading(t.checkout.title);
    await field(t.checkout.cardLast4).fill("1111");
    await button(t.checkout.placeOrder).click();
    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);

    const orders = await (await page.request.get(`${stack.origin}/api/orders`)).json();
    expect(orders).toHaveLength(1);
    // The confirmation shows the order that was placed, note and all.
    await page.getByText(`${t.confirmation.noteLabel} ${note}`).waitFor();
    expect(problems).toEqual([]);
  });
});

/** Signed in from the start, as the demo sign-in would leave the browser. */
const signedInAs = (person: { email: string }) =>
  context.addCookies([{ name: "demo_user", value: encodeURIComponent(person.email), url: stack.origin }]);

/** Waits until `read` gives `expected`. */
const becomes = <T>(read: () => Promise<T>, expected: T) => expect.poll(read, { timeout: 10_000 }).toEqual(expected);

describe("the menu", () => {
  it("is searched by any word, filtered by category, sorted by price and keeps favourites", async () => {
    const page = await visit();
    const { t, r, burgerName, text, button, field, heading, open } = shop(page, "en");
    await open(r.menu);
    await heading(t.header.menu);
    const names = () => page.locator(".dish-name").allInnerTexts();
    const prices = async () => (await page.locator(".dish .price").allInnerTexts()).map((price) => parseInt(price, 10));
    const search = field(t.menu.searchPlaceholder);

    // Spaces around the words, as a phone's keyboard leaves them, and a word that only the description has.
    await search.fill("  classic   burger ");
    await becomes(names, [burgerName]);
    await search.fill("noodles");
    await becomes(names, products.filter((p) => /noodles/i.test(`${p.name} ${p.description}`)).map((p) => p.name));
    await search.fill("zzz");
    await text(t.menu.noItems);
    await text(t.menu.count(0));
    await search.fill("");

    const drinks = products.filter((p) => p.category === "drink").map((p) => p.price);
    await button(t.menu.categories.drink).click();
    await text(t.menu.count(drinks.length));
    await becomes(prices, [...drinks].sort((a, b) => b - a));
    // The button is named by what it says.
    await button(t.menu.sortHigh).click();
    await button(t.menu.sortLow).waitFor();
    await becomes(prices, [...drinks].sort((a, b) => a - b));

    await button(t.menu.categories.favorites).click();
    await text(t.menu.noFavorites);
    await button(t.menu.categories.all).click();
    await button(t.menu.toggleFavorite(burgerName)).click();
    await button(t.menu.categories.favorites).click();
    await becomes(names, [burgerName]);
    expect(problems).toEqual([]);
  });

  it("says it is loading until the dishes are there", async () => {
    const page = await visit();
    const { t, r, text, open } = shop(page, "sv");
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/products", async (route) => {
      await gate;
      await route.continue();
    });
    await open(r.menu);
    await text(t.auth.loading);
    expect(await page.getByText(t.menu.count(0), { exact: true }).count()).toBe(0);
    release();
    await text(t.menu.count(products.length));
    expect(problems).toEqual([]);
  });

  it("opens the dish pressed on the home page, and the back button closes its sheet", async () => {
    const page = await visit();
    const { t, r, burgerName, heading, at, open } = shop(page, "en");
    const sheet = page.getByRole("dialog", { name: burgerName });
    const card = page.locator(".strip-card").filter({ hasText: burgerName });
    const dish = page.locator(".dish-open").filter({ hasText: burgerName });

    await open(r.home);
    await card.click();
    await at(r.menu);
    await sheet.waitFor();
    // Closing leaves the visitor on the menu, and one step back is the home page.
    await sheet.getByRole("button", { name: t.menu.close }).click();
    await sheet.waitFor({ state: "detached" });
    await at(r.menu);
    await page.goBack();
    await at(r.home);

    await card.click();
    await sheet.waitFor();
    await sheet.getByRole("button", { name: t.menu.close }).click();
    for (const close of ["back", "button", "escape"] as const) {
      await dish.click();
      await sheet.waitFor();
      if (close === "back") await page.goBack();
      else if (close === "escape") await page.keyboard.press("Escape");
      else await sheet.getByRole("button", { name: t.menu.close }).click();
      await sheet.waitFor({ state: "detached" });
      await at(r.menu);
      await heading(t.header.menu);
    }
    // None of the three left a step of its own behind.
    await page.goBack();
    await at(r.home);
    expect(problems).toEqual([]);
  });

  it("is shown in a browser that blocks the site's storage", async () => {
    const page = await visit();
    const { t, r, burgerName, text, button, heading, open } = shop(page, "en");
    await page.addInitScript(() =>
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      }),
    );
    await open(r.menu);
    await heading(t.header.menu);
    await text(t.menu.count(products.length));
    await button(t.menu.toggleFavorite(burgerName)).click();
    await page.locator(".dish-open").filter({ hasText: burgerName }).click();
    await page.getByRole("dialog").getByRole("button", { name: t.menu.addToCart(1) }).click();
    await heading(t.header.menu);
    expect(problems).toEqual([]);
  });
});

describe("the cart", () => {
  it("loses a removed dish and is cleared, keeps the focus, and leads an empty checkout back to itself", async () => {
    const page = await visit();
    const { t, r, burgerName, text, button, at, open, cartTotal, fillCart } = shop(page, "en");
    await fillCart();
    await open(r.cart);
    const focused = () => page.evaluate(() => document.activeElement?.tagName);

    const coffeeButton = button(t.cart.removeItem(coffee.name));
    await coffeeButton.click();
    await coffeeButton.waitFor({ state: "detached" });
    await cartTotal(2 * burger.price);
    await button(t.cart.removeItem(burgerName)).waitFor();
    expect(await focused()).not.toBe("BODY");

    await button(t.cart.clearCart).click();
    await text(t.cart.emptyMessage);
    expect(await focused()).not.toBe("BODY");

    // Nothing to check out: no sign-in is asked for.
    await open(r.checkout);
    await at(r.cart);
    await text(t.cart.emptyMessage);
    expect(problems).toEqual([]);
  });

  it.each(["sv", "en"] as const)("takes the menu's price for a dish stored at an old one, and says so (%s)", async (lang) => {
    const page = await visit();
    const { t, r, text, open, cartTotal } = shop(page, lang);
    await open(r.home);
    await page.evaluate(
      (item) => localStorage.setItem("drone-cart", JSON.stringify([item])),
      { ...burger, price: burger.price - 40, quantity: 2 },
    );
    await open(r.cart);
    await text(t.cart.repriced);
    await cartTotal(2 * burger.price);
    expect(problems).toEqual([]);
  });
});

/** A person with a complete profile, at the checkout with the usual cart. */
async function atCheckout(page: Page, lang: Lang) {
  const tools = shop(page, lang);
  await signedInAs(maya);
  await tools.fillCart();
  await tools.open(tools.r.checkout);
  await tools.heading(tools.t.checkout.title);
  await tools.field(tools.t.checkout.cardLast4).fill("4242");
  return tools;
}

describe("the checkout, when the order is refused", () => {
  it("shows the new total after a price change, and orders at it when pressed again", async () => {
    const page = await visit();
    // The page is shown a burger 10 kronor cheaper than the API sells, until the API has refused that total.
    let stale = true;
    await page.route("**/api/products", async (route) => {
      const response = await route.fetch();
      const menu = (await response.json()) as typeof products;
      if (stale) menu.find((p) => p.id === burger.id)!.price -= 10;
      await route.fulfill({ response, json: menu });
    });
    await page.route("**/api/orders", async (route) => {
      const response = await route.fetch();
      if (response.status() === 409) stale = false;
      await route.fulfill({ response });
    });
    const { t, r, text, button, heading, at, cartTotal } = await atCheckout(page, "en");
    await cartTotal(total - 20);
    await button(t.checkout.placeOrder).click();
    await text(t.checkout.priceChanged);
    await cartTotal(total);
    await button(t.checkout.placeOrder).click();
    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);
    expect(problems).toEqual([]);
  });

  it("takes a dish that left the menu meanwhile out of the cart, and says that nothing was ordered", async () => {
    const page = await visit();
    let gone = false;
    await page.route("**/api/products", async (route) => {
      const response = await route.fetch();
      const menu = (await response.json()) as typeof products;
      await route.fulfill({ response, json: gone ? menu.filter((p) => p.id !== burger.id) : menu });
    });
    await page.route("**/api/orders", async (route) => {
      gone = true;
      const fields = { "items[0].productId": "is not a product on the menu" };
      await route.fulfill({ status: 400, json: { error: "invalid_request", fields } });
    });
    const { t, text, button, cartTotal } = await atCheckout(page, "sv");
    await button(t.checkout.placeOrder).click();
    await text(t.checkout.nothingOrdered);
    await text(t.cart.offMenu(1));
    await cartTotal(coffee.price);
    expect(problems).toEqual([]);
  });

  it.each(["sv", "en"] as const)("says why at the limits of orders and of requests (%s)", async (lang) => {
    const page = await visit();
    let code = "too_many_orders";
    await page.route("**/api/orders", (route) => route.fulfill({ status: 429, json: { error: code } }));
    const { t, text, button } = await atCheckout(page, lang);
    await button(t.checkout.placeOrder).click();
    await text(t.checkout.tooManyOrders);
    code = "too_many_requests";
    await button(t.checkout.placeOrder).click();
    await text(t.checkout.tooManyRequests);
    expect(problems).toEqual([]);
  });

  it("does on Enter what the button does", async () => {
    const page = await visit();
    const { t, r, text, field, heading, at } = await atCheckout(page, "en");
    const city = field(t.checkout.city);
    await city.fill("");
    await field(t.checkout.phoneNumber).press("Enter");
    await text(t.validation.cityRequired);
    await city.fill("Göteborg");
    await city.press("Enter");
    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);
    expect(problems).toEqual([]);
  });
});

describe("the checkout before the sign-in", () => {
  it("keeps the cart and what was typed through the sign-in, and nothing of it in the tab afterwards", async () => {
    const page = await visit();
    const { t, r, text, button, field, heading, at, fillCart, cartTotal } = shop(page, "sv");
    await fillCart();
    await page.getByRole("link", { name: new RegExp(`^${t.header.viewCartAria(0)}`) }).click();
    await page.getByRole("link", { name: t.cart.proceedToCheckout }).click();
    await at(r.checkout);
    await cartTotal(total);
    await text(t.checkout.savedDetails);
    await text(t.checkout.signInNote);
    await field(t.checkout.streetAddress).fill("Ny gata 2");
    await field(t.checkout.notes).fill(note);
    await button(t.checkout.signIn).click();
    await at(r.login);
    // A sign-in by way of Google comes back as a new page load, with nothing but the tab's own storage.
    await page.goto(`${stack.origin}${r.login}`);
    await button(t.auth.demoContinueAs(maya.name)).click();
    await at(r.checkout);
    await heading(t.checkout.title);
    await cartTotal(total);
    // Her saved name, and the address that was typed, not half of each.
    expect(await field(t.checkout.fullName).inputValue()).not.toBe("");
    expect(await field(t.checkout.streetAddress).inputValue()).toBe("Ny gata 2");
    expect(await field(t.checkout.city).inputValue()).toBe("");
    expect(await field(t.checkout.notes).inputValue()).toBe(note);
    expect(await page.evaluate(() => sessionStorage.getItem("drone-checkout"))).toBeNull();
    expect(problems).toEqual([]);
  });
});

describe("an order and its confirmation", () => {
  it("is shown also when the account cannot be read right after the details were saved", async () => {
    const page = await visit();
    const { t, r, text, button, field, heading, at, open, fillCart } = shop(page, "en");
    await signedInAs(jane);
    // Nothing kept: the checkout has to save the details before it orders.
    expect((await page.request.delete(`${stack.origin}/api/users/me/data`)).ok()).toBe(true);
    await fillCart();
    await open(r.checkout);
    await heading(t.checkout.title);
    await field(t.checkout.fullName).fill(delivery.fullName);
    await field(t.checkout.streetAddress).fill(delivery.streetAddress);
    await field(t.checkout.city).fill(delivery.city);
    await field(t.checkout.postalCode).fill(delivery.postalCode);
    await field(t.checkout.phoneNumber).fill(delivery.phone);
    await field(t.checkout.cardLast4).fill("4242");
    await page.route("**/api/users/me", (route) =>
      route.request().method() === "GET" ? route.fulfill({ status: 503, json: { error: "unavailable" } }) : route.continue(),
    );
    const refused = page.waitForResponse((response) => response.status() === 503);
    await button(t.checkout.placeOrder).click();
    await refused;
    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);
    await text(delivery.fullName);
    await page.waitForTimeout(500);
    await at(r.confirmation);
    await heading(t.confirmation.thankYouTitle);
    expect(problems.filter((problem) => !problem.startsWith("503 "))).toEqual([]);
  });

  it("leads home for an order that is not the person's", async () => {
    const page = await visit();
    const { r, at } = shop(page, "en");
    await signedInAs(maya);
    await page.goto(`${stack.origin}${r.confirmation}?order=00000000-0000-4000-8000-000000000000`);
    await at(r.home);
    expect(problems).toEqual([]);
  });
});

describe("the sign-in page on a phone", () => {
  it.each(["sv", "en"] as const)("says that this is a demo above the sign-in, without scrolling (%s)", async (lang) => {
    const page = await visit();
    const { t, r, open } = shop(page, lang);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(r.login);
    const note = page.locator(".account-intro .demo-note");
    expect(await note.innerText()).toContain(t.auth.demoNote);
    const [said, signIn] = [(await note.boundingBox())!, (await page.locator(".account-signin").boundingBox())!];
    expect(said.y + said.height).toBeLessThanOrEqual(signIn.y);
    expect(said.y + said.height).toBeLessThan(844);
    await note.getByRole("link", { name: t.footer.privacy }).waitFor();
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

    // The home page stands with no dishes: no empty strip, no count, nothing thrown.
    await Promise.all([page.waitForResponse((response) => response.url().endsWith("/api/products")), open(r.home)]);
    await heading(t.header.title);
    await page.waitForTimeout(500);
    expect(await page.locator(".strip").count()).toBe(0);
    expect(await page.getByText(t.home.railDishes, { exact: true }).count()).toBe(0);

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
