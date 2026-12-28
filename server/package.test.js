// What the API image holds: server/ is a package of its own, and the process runs with that package's
// dependencies and nothing else from the project.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { isBuiltin } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (/** @type {string} */ path) => readFileSync(join(root, path), "utf8");
const json = (/** @type {string} */ path) => JSON.parse(read(path));
const KIT = "@konrad-dahl/clerk-kit";
// The files of server/ that reach the image; .dockerignore keeps the rest out.
const shipped = (/** @type {string} */ name) => !name.endsWith(".test.js") && !["test-helpers.js", "fixtures", "node_modules"].includes(name);
/** The packages server/package-lock.json installs, as their folders. */
const locked = () => Object.keys(json("server/package-lock.json").packages).filter(Boolean);

const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (probe.address());
      probe.close(() => resolve(port));
    });
  });

/** @type {(() => unknown)[]} */
const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe("the API's own package", () => {
  it("has the Clerk kit as its only dependency, from the same release as the site", () => {
    const api = json("server/package.json");
    expect(api.type).toBe("module");
    expect(api.dependencies).toEqual({ [KIT]: json("package.json").dependencies[KIT] });
    for (const field of ["devDependencies", "optionalDependencies", "peerDependencies", "scripts"]) {
      expect(api[field], field).toBeUndefined();
    }
  });

  it("locks the versions the tests run against", () => {
    const site = json("package-lock.json").packages;
    const api = json("server/package-lock.json").packages;
    expect(locked().sort()).toEqual([`node_modules/${KIT}`, "node_modules/jose"]);
    for (const name of locked()) {
      expect(api[name].version, name).toBe(site[name].version);
      expect(api[name].resolved, name).toBe(site[name].resolved);
      expect(api[name].integrity, name).toBe(site[name].integrity);
    }
  });

  it("imports nothing but Node, its own files and its dependencies", () => {
    const allowed = Object.keys(json("server/package.json").dependencies);
    for (const file of readdirSync(join(root, "server")).filter((name) => shipped(name) && name.endsWith(".js"))) {
      const imports = read(`server/${file}`).matchAll(/^(?:import|export)\s(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm);
      for (const [, id] of imports) {
        const ok = id.startsWith("./") || isBuiltin(id) || allowed.some((name) => id === name || id.startsWith(`${name}/`));
        expect(ok, `server/${file} imports ${id}`).toBe(true);
      }
    }
  });

  it("starts and answers with those packages alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dd-image-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const app = join(dir, "server");
    cpSync(join(root, "server"), app, { recursive: true, filter: (from) => shipped(basename(from)) });
    for (const name of locked()) cpSync(join(root, name), join(app, name), { recursive: true, dereference: true });

    const port = await freePort();
    const child = spawn(process.execPath, ["server/index.js"], {
      cwd: dir,
      env: { PATH: process.env.PATH, DATA_DIR: join(dir, "data"), HOST: "127.0.0.1", PORT: String(port), AUTH_MODE: "demo" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    cleanups.unshift(() => child.kill());
    await new Promise((resolve, reject) => {
      let text = "";
      for (const stream of [child.stdout, child.stderr]) {
        stream.on("data", (chunk) => {
          text += chunk;
          if (text.includes("API on ")) resolve(undefined);
        });
      }
      child.on("exit", (code) => reject(new Error(`the API stopped with ${code}: ${text}`)));
    });
    expect((await fetch(`http://127.0.0.1:${port}/api/health`)).status).toBe(200);
    expect(await (await fetch(`http://127.0.0.1:${port}/api/products`)).json()).toHaveLength(23);
  });
});

describe("what is built from it", () => {
  it("takes the API image's files from server/ only", () => {
    const sources = [...read("Dockerfile.api").matchAll(/^COPY\s+(?!--from)(.+)$/gm)].flatMap(([, rest]) =>
      rest.trim().split(/\s+/).slice(0, -1),
    );
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) expect(source).toMatch(/^server(\/|$)/);
  });

  it("keeps the style compiler out of the production dependencies", () => {
    const site = json("package.json");
    expect(site.dependencies.sass).toBeUndefined();
    expect(site.devDependencies.sass).toBeDefined();
    expect(json("package-lock.json").packages["node_modules/sass"].dev).toBe(true);
  });
});
