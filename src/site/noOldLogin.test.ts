// The hand-built login is gone: no code compares a password, reads a list of users, keeps a local session or writes a
// full card number. This reads the source and finds none of it.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { dictionary } from "../i18n/dictionary";

const src = fileURLToPath(new URL("..", import.meta.url));

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}${e.name}`;
    return e.isDirectory() ? files(`${full}/`) : [full];
  });

// dictionary.ts and privacy.ts hold page text, which may say the word "password" to a visitor.
const code = files(src).filter((f) => /\.(js|jsx|ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f) && !f.endsWith("/i18n/dictionary.ts") && !f.endsWith("/site/privacy.ts"));

const gone = /password|cardNumber|localUsers|USE_LOCAL|userSession|findUserByCredentials|json-server|\/users["'`]|expiryDate|\bcvv\b/i;

describe("the old login", () => {
  it("reads some source files", () => {
    expect(code.length).toBeGreaterThan(20);
  });
  it("is not in the code", () => {
    for (const file of code) {
      expect(gone.test(readFileSync(file, "utf8")), `${file} still mentions the old login or a card number`).toBe(false);
    }
  });
  it("is mentioned in the dictionary only where the profile page says what the site keeps", () => {
    const hits: string[] = [];
    const walk = (o: object, path: string) =>
      Object.entries(o).forEach(([k, val]) => {
        if (val && typeof val === "object") walk(val, `${path}${k}.`);
        else if (typeof val === "string" && /password|lösenord|cvv|expiry|utgångsdatum/i.test(val)) hits.push(`${path}${k}`);
      });
    walk(dictionary.en, "en.");
    walk(dictionary.sv, "sv.");
    expect(hits.sort()).toEqual(["en.profile.dataText", "sv.profile.dataText"]);
  });
});
