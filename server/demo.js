// `npm run api:demo`: the API in demo mode on a temporary data folder that is removed when it stops.
// The port is 3001 (PORT overrides it); only the loopback address listens.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = mkdtempSync(join(tmpdir(), "drone-delights-demo-"));
const child = spawn(process.execPath, [fileURLToPath(new URL("./index.js", import.meta.url))], {
  stdio: "inherit",
  env: { ...process.env, AUTH_MODE: "demo", NODE_ENV: "development", HOST: "127.0.0.1", PORT: process.env.PORT ?? "3001", DATA_DIR: dataDir },
});

const cleanup = () => rmSync(dataDir, { recursive: true, force: true });
child.on("exit", (code) => {
  cleanup();
  process.exit(code ?? 0);
});
for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) process.on(signal, () => child.kill(signal));
