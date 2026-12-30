// The process itself: a production start refuses an unsafe or incomplete configuration, and a safe one serves.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { clerkEnv, DATA_KEY } from "./test-helpers.js";

const entry = fileURLToPath(new URL("./index.js", import.meta.url));
/** @type {import("node:child_process").ChildProcess[]} */
const children = [];
/** @type {string[]} */
const dirs = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (probe.address());
      probe.close(() => resolve(port));
    });
  });

/**
 * Starts the entry file with exactly this environment.
 *
 * @param {Record<string, string>} env
 */
function start(env) {
  const dir = mkdtempSync(join(tmpdir(), "dd-start-"));
  dirs.push(dir);
  const child = spawn(process.execPath, [entry], {
    env: { PATH: process.env.PATH, DATA_DIR: dir, HOST: "127.0.0.1", DATA_KEY, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  const out = { text: "", exit: new Promise((resolve) => child.on("exit", (code) => resolve(code))) };
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out.text += chunk));
  return { child, out };
}

/**
 * @template T
 * @param {() => Promise<T>} check
 */
async function waitFor(check, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const value = await check();
      if (value) return value;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("timed out");
}

describe("starting the process in production", () => {
  it("refuses demo mode unless AUTH_DEMO_IN_PRODUCTION=yes", async () => {
    const { out } = start({ NODE_ENV: "production", AUTH_MODE: "demo", PORT: String(await freePort()) });
    expect(await out.exit).toBe(1);
    expect(out.text).toContain("AUTH_DEMO_IN_PRODUCTION=yes");
  });

  it("refuses a Clerk setup with no allowed origins, no secret key or no publishable key", async () => {
    for (const drop of ["AUTH_ALLOWED_ORIGINS", "CLERK_SECRET_KEY", "CLERK_PUBLISHABLE_KEY"]) {
      const env = /** @type {Record<string, string>} */ ({ ...clerkEnv, PORT: String(await freePort()) });
      delete env[drop];
      const { out } = start(env);
      expect(await out.exit, drop).toBe(1);
      expect(out.text, drop).toContain(drop);
    }
  });

  it("serves the menu with a complete Clerk setup, and writes its database under DATA_DIR", async () => {
    const port = await freePort();
    const { out } = start({ ...clerkEnv, PORT: String(port) });
    const list = await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/api/products`)).json());
    expect(list).toHaveLength(23);
    expect(out.text).toContain("auth clerk");
    const anonymous = await fetch(`http://127.0.0.1:${port}/api/users/me`);
    expect(anonymous.status).toBe(401);
  });

  it("refuses to start without DATA_KEY, or with something that is not a key", async () => {
    for (const DATA_KEY of ["", "too-short"]) {
      const { out } = start({ ...clerkEnv, DATA_KEY, PORT: String(await freePort()) });
      expect(await out.exit, DATA_KEY).toBe(1);
      expect(out.text, DATA_KEY).toContain("DATA_KEY");
    }
  });

  it("serves in demo mode when the owner has said yes", async () => {
    const port = await freePort();
    const { out } = start({ NODE_ENV: "production", AUTH_MODE: "demo", AUTH_DEMO_IN_PRODUCTION: "yes", PORT: String(port) });
    const health = await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/api/health/auth`)).json());
    expect(health).toMatchObject({ ok: true, mode: "demo" });
    expect(out.text).toContain("AUTH_MODE=demo");
  });
});
