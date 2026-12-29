// Payment on Stripe's page in a real browser, against the demo API with a stubbed Stripe: the checkout leaves for the
// payment page, the browser's back button brings the cart back, coming back says "waiting" until the signed webhook has
// spoken, and a paid order is cancelled and refunded from the account page. The stub's payment page is a page the test
// answers with; nothing reaches Stripe.
import { firefox, type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import people from "../server/seed/demo-people.json";
import products from "../server/seed/products.json";
import { startApi, stripeSignature, stripeStub } from "../server/test-helpers.js";
import { dictionary, type Lang } from "../src/i18n/dictionary";
import { privacy, stripeSection } from "../src/site/privacy";
import { routes } from "../src/site/routes";
import { startStack } from "./stack";

const [, , maya] = people; // her profile is complete, so the checkout is filled in already
const burger = products.find((p) => p.name === "Classic Burger")!;

const stripe = stripeStub();
let stack: Awaited<ReturnType<typeof startStack>>;
let browser: Browser;
let context: BrowserContext;
let problems: string[];

beforeAll(async () => {
  stack = await startStack("demo", (siteUrl) => startApi({ stripe, siteUrl }));
  browser = await firefox.launch({ executablePath: process.env.E2E_BROWSER_PATH || undefined });
});

afterAll(async () => {
  await browser?.close();
  await stack?.close();
});

afterEach(async () => {
  await context?.close();
});

async function visit(): Promise<Page> {
  problems = [];
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(10_000);
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(`${stack.origin}/`)) return route.continue();
    if (url.startsWith("https://checkout.stripe.com/")) {
      // As Stripe's page does, it has a way back to the address the session names for that.
      const back = [...stripe.sessions.values()].find((s) => s.url === url)?.form.cancel_url ?? "";
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><title>Stub</title><a href="${back}">Back</a>` });
    }
    problems.push(`a request outside the site: ${url}`);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`uncaught on ${page.url()}: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 500) problems.push(`${response.status()} from ${response.url()}`);
  });
  return page;
}

/** What Stripe sends the site, signed. */
let events = 0;
async function tell(page: Page, type: string, object: unknown) {
  const body = JSON.stringify({ id: `evt_e2e_${++events}`, type, data: { object } });
  const answer = await page.request.post(`${stack.origin}/api/stripe/webhook`, {
    data: body,
    headers: { "Content-Type": "application/json", "Stripe-Signature": stripeSignature(body) },
  });
  expect(answer.status()).toBe(200);
}

/** One burger in the cart, signed in, at the checkout. */
async function toCheckout(page: Page, lang: Lang) {
  const t = dictionary[lang];
  const r = routes[lang];
  await page.goto(`${stack.origin}${r.menu}`);
  await page.locator(".dish-open").filter({ hasText: lang === "sv" ? burger.nameSv : burger.name }).click();
  await page.getByRole("dialog").getByRole("button", { name: t.menu.addToCart(1) }).click();
  await page.goto(`${stack.origin}${r.checkout}`);
  await page.getByRole("button", { name: t.auth.demoContinueAs(maya.name) }).click();
  await page.getByRole("button", { name: t.checkout.toPayment }).waitFor();
}

describe.each(["sv", "en"] as const)("payment on Stripe's page in %s", (lang) => {
  const t = dictionary[lang];
  const r = routes[lang];

  it("pays on Stripe's page, trusts the webhook only, and refunds a cancelled order", async () => {
    const page = await visit();
    const text = (value: string) => page.getByText(value, { exact: true }).first().waitFor();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const inCart = () => page.locator(".cart-count").getByText("1", { exact: true }).waitFor();

    await toCheckout(page, lang);
    await text(t.checkout.stripeNote);
    expect(await page.getByRole("radiogroup").count()).toBe(0);
    expect(await page.getByLabel(t.checkout.cardLast4, { exact: true }).count()).toBe(0);
    const before = stripe.sessions.size;
    await button(t.checkout.toPayment).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const session = stripe.session();
    expect(session.form["payment_method_types[1]"]).toBe("swish");

    // Back without paying, by the payment page's own link: the cart is there and leads to the same payment page.
    await page.getByRole("link", { name: "Back" }).click();
    await page.waitForURL(`${stack.origin}${r.checkout}`);
    await inCart();
    await button(t.checkout.toPayment).click();
    await page.waitForURL(session.url ?? "");
    expect(stripe.sessions.size).toBe(before + 1);

    // Coming back says nothing about money.
    await page.goto(session.form.success_url);
    await page.getByRole("heading", { level: 1, name: t.confirmation.waitingTitle }).waitFor();
    await inCart();
    await button(t.confirmation.checkAgain).click();
    await text(t.confirmation.stillWaiting);

    await tell(page, "checkout.session.completed", stripe.pay(session.id));
    await button(t.confirmation.checkAgain).click();
    await page.getByRole("heading", { level: 1, name: t.confirmation.thankYouTitle }).waitFor();
    await text(t.confirmation.stripeDemoNote);
    await page.locator(".cart-count").waitFor({ state: "detached" });

    // The order is still known, to the other language too, though the address no longer names it.
    const other = lang === "sv" ? "en" : "sv";
    expect(page.url()).toBe(`${stack.origin}${r.confirmation}`);
    await page.getByRole("link", { name: t.header.languageAria }).click();
    await page.getByRole("heading", { level: 1, name: dictionary[other].confirmation.thankYouTitle }).waitFor();
    await page.getByRole("link", { name: dictionary[other].header.languageAria }).click();

    await page.getByRole("link", { name: t.confirmation.viewOrders }).click();
    await button(t.profile.showOrderHistory).click();
    const entry = page.locator(".order-entry").first();
    await entry.locator(".order-state").getByText(t.profile.states.paid).waitFor();
    const dialog = page.getByRole("dialog");
    await entry.getByRole("button", { name: t.profile.cancelOrder }).click();
    await dialog.getByText(t.profile.cancelPaidText).waitFor();
    await dialog.getByRole("button", { name: t.profile.cancelKeep }).click();
    await dialog.waitFor({ state: "hidden" });
    await entry.getByRole("button", { name: t.profile.cancelOrder }).click();
    const refunds = stripe.refundCalls().length;
    await dialog.getByRole("button", { name: t.profile.cancelConfirm }).click();
    await text(t.profile.cancelledRefunded);
    await entry.locator(".order-state").getByText(t.profile.states.refunded).waitFor();
    expect(await entry.getByRole("button", { name: t.profile.cancelOrder }).count()).toBe(0);
    expect(stripe.refundCalls()).toHaveLength(refunds + 1);

    // The refund then fails: neither the history nor the order's own page calls it refunded any more.
    await tell(page, "refund.failed", { id: `re_test_${refunds + 1}`, status: "failed" });
    await page.goto(`${stack.origin}${r.profile}`);
    await button(t.profile.showOrderHistory).click();
    await entry.locator(".order-state").getByText(t.profile.states.refund_failed).waitFor();
    await text(t.profile.refundFailedNote);
    expect(await entry.getByRole("button", { name: t.profile.cancelOrder }).count()).toBe(0);
    await page.goto(session.form.success_url);
    await page.getByRole("heading", { level: 1, name: t.confirmation.refundFailedTitle }).waitFor();

    await page.goto(`${stack.origin}${r.privacy}`);
    await page.getByRole("heading", { level: 2, name: stripeSection[lang].h }).waitFor();
    expect(await page.getByRole("heading", { level: 2 }).count()).toBe(privacy[lang].sections.length + 1);
    expect(await page.locator(".privacy").innerText()).not.toMatch(/simul/i);
    expect(problems).toEqual([]);
  });

  it("orders the same basket anew after a payment whose confirmation was never seen", async () => {
    const page = await visit();
    await toCheckout(page, lang);
    const pay = page.getByRole("button", { name: t.checkout.toPayment });
    await pay.click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const first = stripe.session();
    stripe.pay(first.id);

    // Sent again before Stripe's message is in: the order that waits, and its confirmation leaves the cart alone.
    await page.goto(`${stack.origin}${r.checkout}`);
    await pay.click();
    await page.getByRole("heading", { level: 1, name: t.confirmation.waitingTitle }).waitFor();
    await tell(page, "checkout.session.completed", first);
    await page.getByRole("button", { name: t.confirmation.checkAgain }).click();
    await page.getByRole("heading", { level: 1, name: t.confirmation.thankYouTitle }).waitFor();
    await page.locator(".cart-count").getByText("1", { exact: true }).waitFor();

    // The same basket now is a new order, with a payment page of its own.
    await page.goto(`${stack.origin}${r.checkout}`);
    await pay.click();
    await page.waitForURL("https://checkout.stripe.com/**");
    expect(stripe.session().id).not.toBe(first.id);
    expect(stripe.session().form.client_reference_id).not.toBe(first.form.client_reference_id);
    expect(problems).toEqual([]);
  });

  it("says when a payment did not go through, and keeps the cart", async () => {
    const page = await visit();
    await toCheckout(page, lang);
    await page.getByRole("button", { name: t.checkout.toPayment }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const session = stripe.session();
    await tell(page, "checkout.session.async_payment_failed", stripe.decline(session.id));

    await page.goto(session.form.success_url);
    await page.getByRole("heading", { level: 1, name: t.confirmation.failedTitle }).waitFor();
    await page.getByRole("link", { name: t.confirmation.backToCheckout }).click();
    await page.getByRole("button", { name: t.checkout.toPayment }).waitFor();
    await page.locator(".cart-count").getByText("1", { exact: true }).waitFor();
    expect(problems).toEqual([]);
  });
});
