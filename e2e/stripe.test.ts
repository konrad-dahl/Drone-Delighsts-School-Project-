// Payment on Stripe's page in a real browser, against the demo API with a stubbed Stripe: the checkout leaves for the
// payment page, the browser's back button brings the cart back, coming back says "waiting" and turns to paid by itself
// once the signed webhook has spoken, and a paid order is cancelled and refunded from the account page. An unpaid one is
// paid from there, on its own page whatever is pressed twice, says when its time has run out, and stays cancelled when an
// older answer comes late. The stub's payment page is a page the test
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
let api: Awaited<ReturnType<typeof startApi>>;
let stack: Awaited<ReturnType<typeof startStack>>;
let browser: Browser;
let context: BrowserContext;
let problems: string[];

beforeAll(async () => {
  // The whole file is one person at one address within a minute, more than the API lets a real one ask.
  const limits = { perAddress: 5000, perPerson: 5000 };
  stack = await startStack("demo", async (siteUrl) => (api = await startApi({ stripe, siteUrl, limits })));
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

/** How many orders the signed-in person has. */
const placed = async (page: Page) => (await (await page.request.get(`${stack.origin}/api/orders`)).json()).length as number;

/** One burger in the cart, signed in, at the checkout. */
async function toCheckout(page: Page, lang: Lang) {
  const t = dictionary[lang];
  const r = routes[lang];
  await page.goto(`${stack.origin}${r.menu}`);
  await page.locator(".dish-open").filter({ hasText: lang === "sv" ? burger.nameSv : burger.name }).click();
  await page.getByRole("dialog").getByRole("button", { name: t.menu.addToCart(1) }).click();
  await page.goto(`${stack.origin}${r.checkout}`);
  // Before the sign-in: the order, that Stripe takes the payment, the test card.
  await page.locator(".summary-total").getByText(t.price(burger.price), { exact: true }).waitFor();
  await page.getByText(t.checkout.stripeLede).waitFor();
  await page.getByText(t.checkout.stripeDemoNote).waitFor();
  await page.getByRole("button", { name: t.checkout.signIn, exact: true }).click();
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
    expect(session.form["allowed_payment_method_types[1]"]).toBe("swish");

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
    const steps = page.locator(".order-steps li");
    expect(await steps.count()).toBe(1);

    // Nobody presses anything: the page asks by itself and turns to paid, with the time of each step.
    await tell(page, "checkout.session.completed", stripe.pay(session.id));
    await page.getByRole("heading", { level: 1, name: t.confirmation.thankYouTitle }).waitFor();
    expect(await steps.locator("span").allInnerTexts()).toEqual([t.profile.steps.placed, t.profile.states.paid]);
    expect(await steps.locator("time").count()).toBe(2);
    await text(t.confirmation.stripeDemoNote);
    await page.locator(".cart-count").waitFor({ state: "detached" });

    // The order is still known, to the other language too, though the address no longer names it.
    const other = lang === "sv" ? "en" : "sv";
    expect(page.url()).toBe(`${stack.origin}${r.confirmation}`);
    await page.getByRole("link", { name: t.header.languageAria }).click();
    await page.getByRole("heading", { level: 1, name: dictionary[other].confirmation.thankYouTitle }).waitFor();
    await page.getByRole("link", { name: dictionary[other].header.languageAria }).click();

    await page.getByRole("link", { name: t.confirmation.viewOrders }).click();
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
    await page.locator(".cart-count").getByText("1", { exact: true }).waitFor();

    // The same order is paid from the account page, on a new page of its own.
    const orders = await placed(page);
    await page.getByRole("link", { name: t.confirmation.viewOrders }).click();
    await page.waitForURL(`${stack.origin}${r.profile}`);
    await page.locator(".order-entry").first().getByRole("button", { name: t.profile.payNow }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const second = stripe.session();
    expect(second.id).not.toBe(session.id);
    expect(second.form.client_reference_id).toBe(session.form.client_reference_id);
    await tell(page, "checkout.session.completed", stripe.pay(second.id));
    await page.goto(second.form.success_url);
    await page.getByRole("heading", { level: 1, name: t.confirmation.thankYouTitle }).waitFor();
    expect(await placed(page)).toBe(orders);
    // The cart that went into it is empty, though it was paid from the account page.
    await page.locator(".cart-count").waitFor({ state: "detached" });
    expect(problems).toEqual([]);
  });

  it("opens the one page of an unpaid order for a double click and a second tab", async () => {
    const page = await visit();
    await toCheckout(page, lang);
    await page.getByRole("button", { name: t.checkout.toPayment }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const session = stripe.session();
    const [sessions, orders] = [stripe.sessions.size, await placed(page)];

    const other = await context.newPage();
    for (const tab of [page, other]) await tab.goto(`${stack.origin}${r.profile}`);
    const payNow = (tab: Page) => tab.locator(".order-entry").first().getByRole("button", { name: t.profile.payNow });
    await Promise.all([payNow(page).dblclick(), payNow(other).click()]);
    for (const tab of [page, other]) await tab.waitForURL(session.url ?? "");
    expect(stripe.sessions.size).toBe(sessions);
    expect(await placed(page)).toBe(orders);

    // Paid in one tab. The other one, which still says that it can be paid, opens nothing to pay on.
    await other.goto(`${stack.origin}${r.profile}`);
    await payNow(other).waitFor();
    await other.route("**/api/orders", (route) => route.abort());
    await tell(page, "checkout.session.completed", stripe.pay(session.id));
    await payNow(other).click();
    await other.locator(".order-entry").first().locator(".order-state").getByText(t.profile.states.paid).waitFor();
    expect(other.url()).toBe(`${stack.origin}${r.profile}`);
    expect(stripe.sessions.size).toBe(sessions);
    expect(problems).toEqual([]);
  });

  it("says that the time to pay has run out, and offers no payment for that order", async () => {
    const page = await visit();
    await toCheckout(page, lang);
    await page.getByRole("button", { name: t.checkout.toPayment }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const session = stripe.session();
    const uuid = session.form.client_reference_id;
    await page.goto(`${stack.origin}${r.profile}`);
    const entry = page.locator(".order-entry").first();
    await entry.getByRole("button", { name: t.profile.payNow }).waitFor();

    // An hour later: Stripe has closed the page, and its message about that has not come.
    const then = new Date(Date.now() - 61 * 60_000).toISOString();
    api.db.prepare("UPDATE payments SET created_at = ? WHERE reference = ?").run(then, session.id);
    Object.assign(session, { status: "expired", url: null });
    const sessions = stripe.sessions.size;
    await entry.getByRole("button", { name: t.profile.payNow }).click();
    await entry.locator(".order-state").getByText(t.profile.expired).waitFor();
    await entry.getByText(t.profile.expiredNote).waitFor();
    expect(await entry.getByRole("button").count()).toBe(0);
    expect(stripe.sessions.size).toBe(sessions);

    await page.goto(`${stack.origin}${r.confirmation}?order=${uuid}`);
    await page.getByRole("heading", { level: 1, name: t.confirmation.expiredTitle }).waitFor();
    expect(problems).toEqual([]);
  });

  it("keeps a cancelled order cancelled when an older answer comes late", async () => {
    const page = await visit();
    await toCheckout(page, lang);
    await page.getByRole("button", { name: t.checkout.toPayment }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    await page.goto(`${stack.origin}${r.profile}`);
    const entry = page.locator(".order-entry").first();
    await entry.getByRole("button", { name: t.profile.payNow }).waitFor();

    // The page's next question is answered with the list as it is now, but only after the cancellation.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = () => {};
    const asked = new Promise<void>((resolve) => (held = resolve));
    let delivered = () => {};
    const late = new Promise<void>((resolve) => (delivered = resolve));
    await page.route(
      "**/api/orders",
      async (route) => {
        const response = await route.fetch();
        held();
        await gate;
        await route.fulfill({ response });
        delivered();
      },
      { times: 1 },
    );
    await asked;
    await entry.getByRole("button", { name: t.profile.cancelOrder }).click();
    await page.getByRole("dialog").getByRole("button", { name: t.profile.cancelConfirm }).click();
    const state = entry.locator(".order-state");
    await state.getByText(t.profile.states.cancelled, { exact: false }).waitFor();
    release();
    await late;
    await page.waitForTimeout(500);
    expect(await state.innerText()).toContain(t.profile.states.cancelled);
    expect(await entry.getByRole("button").count()).toBe(0);
    expect(problems).toEqual([]);
  });
});
