// When Clerk is loaded, in a real browser and the build that signs in with Clerk: not for a visitor who is not signed
// in, except on the login page, and on every page for one who is. The instance does not exist and every request that
// leaves the site is recorded and stopped, so the test sees what the page asks Clerk for and nothing is fetched.
import { firefox, type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { dictionary } from "../src/i18n/dictionary";
import { routes } from "../src/site/routes";
import { CLERK_HOST, startStack } from "./stack";

let stack: Awaited<ReturnType<typeof startStack>>;
let browser: Browser;
let context: BrowserContext;
/** Every address outside the site that a page asked for. */
let outside: string[];

beforeAll(async () => {
  stack = await startStack("clerk");
  browser = await firefox.launch({ executablePath: process.env.E2E_BROWSER_PATH || undefined });
});

afterAll(async () => {
  await browser?.close();
  await stack?.close();
});

afterEach(async () => {
  await context?.close();
});

/** A visitor whose browser holds these cookies and nothing else. */
async function visit(cookies: Record<string, string> = {}): Promise<Page> {
  outside = [];
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(10_000);
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(`${stack.origin}/`)) return route.continue();
    outside.push(url);
    return route.abort();
  });
  await context.addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: stack.origin })));
  return context.newPage();
}

const clerkScripts = () => outside.filter((url) => new URL(url).host === CLERK_HOST && url.includes("clerk-js"));
const open = async (page: Page, path: string) => {
  await page.goto(`${stack.origin}${path}`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1 }).waitFor();
};
const clerkAsked = () => expect.poll(() => clerkScripts().length, { timeout: 10_000 }).toBeGreaterThan(0);

describe.each(["sv", "en"] as const)("a visitor who is not signed in, in %s", (lang) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const signIn = (page: Page) => page.getByRole("link", { name: t.header.signIn, exact: true });

  it("loads no Clerk script on the home page, the menu, the cart or the privacy page", async () => {
    const page = await visit();
    for (const path of [r.home, r.menu, r.cart, r.privacy]) {
      await open(page, path);
      await signIn(page).waitFor();
    }
    // Also not when moving between them without a page load.
    await page.locator(".site-nav").getByRole("link", { name: t.header.menu, exact: true }).click();
    await page.waitForURL(`${stack.origin}${r.menu}`);
    await page.waitForLoadState("networkidle");
    expect(outside).toEqual([]);
    expect(await page.locator("script[src*='clerk']").count()).toBe(0);
  });

  it("sees the checkout with the order, and Clerk is loaded only once the sign-in is asked for", async () => {
    const page = await visit();
    await page.addInitScript(() =>
      localStorage.setItem("drone-cart", JSON.stringify([{ id: 2, name: "Classic Burger", price: 99, image: "burger.png", quantity: 1 }])),
    );
    await open(page, r.checkout);
    await page.getByRole("heading", { level: 1, name: t.checkout.title, exact: true }).waitFor();
    await page.locator(".summary-total").getByText(t.price(99), { exact: true }).waitFor();
    expect(outside).toEqual([]);
    await page.getByRole("button", { name: t.checkout.signIn, exact: true }).click();
    await page.waitForURL(`${stack.origin}${r.login}`);
    await clerkAsked();
  });

  it("reaches the login page from the header's Sign in link, and Clerk is loaded there", async () => {
    const page = await visit();
    await open(page, r.menu);
    expect(outside).toEqual([]);
    await signIn(page).click();
    await page.waitForURL(`${stack.origin}${r.login}`);
    await clerkAsked();
  });

  it("is sent from the account page to the login page, where Clerk is loaded", async () => {
    const page = await visit({ __client_uat: "0" });
    await page.goto(`${stack.origin}${r.profile}`);
    await page.waitForURL(`${stack.origin}${r.login}`);
    await clerkAsked();
  });
});

// Every request that leaves the site is stopped here, so Clerk's script never arrives: as with a blocker, a company
// network or an outage at Clerk.
describe.each(["sv", "en"] as const)("when Clerk's script does not load, in %s", (lang) => {
  const t = dictionary[lang];
  const r = routes[lang];

  it.each(["login", "checkout", "profile"] as const)("the %s page says that sign-in is not available", async (key) => {
    const page = await visit(key === "login" ? {} : { __client_uat: "1798459200" });
    // Something in the cart, or the checkout has nothing to sign in for.
    await page.addInitScript(() =>
      localStorage.setItem("drone-cart", JSON.stringify([{ id: 2, name: "Classic Burger", price: 99, image: "burger.png", quantity: 1 }])),
    );
    await page.goto(`${stack.origin}${r[key]}`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    if (key !== "login") await page.getByText(t.auth.loading, { exact: true }).waitFor();
    await page.getByRole("alert").getByText(t.auth.unavailable, { exact: true }).waitFor({ timeout: 20_000 });
    await page.getByRole("button", { name: t.checkout.tryAgain, exact: true }).waitFor();
    await page.getByRole("link", { name: t.header.signIn, exact: true }).waitFor();
    expect(new URL(page.url()).pathname).toBe(r[key]);
  });
});

describe("Clerk's cookies", () => {
  it("do not count when they say signed out", async () => {
    const page = await visit({ __client_uat: "0" });
    await open(page, routes.sv.home);
    await open(page, routes.sv.menu);
    expect(outside).toEqual([]);
  });

  it.each([
    ["__client_uat", "1798459200"],
    ["__session", "a.session.token"],
  ])("load Clerk on the home page and the menu when %s says signed in", async (name, value) => {
    for (const path of [routes.sv.home, routes.sv.menu]) {
      const page = await visit({ [name]: value });
      await page.goto(`${stack.origin}${path}`);
      await clerkAsked();
      await context.close();
    }
  });
});
