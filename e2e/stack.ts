// What the browser tests walk against: the site built in demo mode (or with Clerk's sign-in) and served by
// `vite preview`, with /api forwarded to the API of `npm run api:demo`. Each runs in its own process on a free port of
// the loopback address.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = join(root, "node_modules/vite/bin/vite.js");
const api = join(root, "server/demo.js");

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** The caller's environment without what would change the build or the servers, then `extra`. */
function environment(extra: Record<string, string>): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => !/^(VITE_|AUTH_|CLERK_)|^(NODE_ENV|FORCE_COLOR)$/.test(name));
  return { ...Object.fromEntries(kept), NO_COLOR: "1", ...extra };
}

const start = (args: string[], env: Record<string, string>) =>
  spawn(process.execPath, args, { cwd: root, env: environment(env), stdio: ["ignore", "pipe", "pipe"] });

/** Resolves when the process has printed `line`; rejects with its output when it ends first. */
function printed(child: ChildProcess, line: string) {
  return new Promise<void>((resolve, reject) => {
    let output = "";
    const read = (chunk: Buffer) => {
      output += chunk;
      if (output.includes(line)) resolve();
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`the process ended with ${code} before printing "${line}":\n${output}`)));
  });
}

async function stop(child: ChildProcess | undefined) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gone = once(child, "exit");
  child.kill("SIGTERM");
  await gone;
}

/** A publishable key for an instance that does not exist, as CI builds the site image with. */
const PLACEHOLDER_KEY = "pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk";
export const CLERK_HOST = "example.clerk.accounts.dev";

/** An API run in the test's own process, told the site's address: how the Stripe test gives it a stubbed Stripe. */
export type OwnApi = (siteUrl: string) => Promise<{ url: string; close: () => unknown }>;

export async function startStack(auth: "demo" | "clerk" = "demo", ownApi?: OwnApi) {
  const outDir = mkdtempSync(join(tmpdir(), "drone-delights-e2e-"));
  let apiProcess: ChildProcess | undefined;
  let siteProcess: ChildProcess | undefined;
  let own: Awaited<ReturnType<OwnApi>> | undefined;

  const stopApi = async () => {
    await own?.close();
    own = undefined;
    await stop(apiProcess);
  };
  const close = async () => {
    await stop(siteProcess);
    await stopApi();
    rmSync(outDir, { recursive: true, force: true });
  };

  try {
    const [apiPort, sitePort] = [await freePort(), await freePort()];
    const origin = `http://127.0.0.1:${sitePort}`;
    own = await ownApi?.(origin);
    const mode = auth === "demo" ? ["--mode", "demo"] : [];
    const env = {
      VITE_AUTH_MODE: auth,
      VITE_CLERK_PUBLISHABLE_KEY: auth === "demo" ? "" : PLACEHOLDER_KEY,
      VITE_API_URL: "/api",
      API_PROXY_TARGET: own?.url ?? `http://127.0.0.1:${apiPort}`,
    };

    const build = start([vite, "build", ...mode, "--outDir", outDir, "--emptyOutDir"], env);
    let buildOutput = "";
    build.stdout.on("data", (chunk) => (buildOutput += chunk));
    build.stderr.on("data", (chunk) => (buildOutput += chunk));
    const [code] = await once(build, "close");
    if (code !== 0) throw new Error(`the site did not build:\n${buildOutput}`);

    if (!own) {
      apiProcess = start([api], { PORT: String(apiPort) });
      await printed(apiProcess, "API on");
    }

    siteProcess = start(
      [vite, "preview", ...mode, "--outDir", outDir, "--host", "127.0.0.1", "--port", String(sitePort), "--strictPort"],
      env,
    );
    await printed(siteProcess, origin);

    return { origin, stopApi, close };
  } catch (error) {
    await close();
    throw error;
  }
}
