// Contact details at rest. Each value is encrypted on its own with AES-256-GCM, and an e-mail address also has a keyed
// hash, so that a person's row can still be found by it. The key is DATA_KEY, from the environment, and it is not kept
// with the database: without it the encrypted columns cannot be read by anyone, this API included.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Marks an encrypted value, and says how it was made. */
const VERSION = "v1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** 32 bytes in base64, with or without its padding. */
const KEY_TEXT = /^[A-Za-z0-9+/]{43}=?$/;

/**
 * The 32 bytes a key is written as.
 *
 * @param {string} text
 * @param {string} name  where the text came from, for the message
 */
export function parseKey(text, name = "DATA_KEY") {
  const trimmed = text.trim();
  if (!KEY_TEXT.test(trimmed)) throw new Error(`${name} must be 32 random bytes in base64 (openssl rand -base64 32)`);
  return Buffer.from(trimmed, "base64");
}

/**
 * DATA_KEY from the environment. A production process must have it. Any other one without it makes a key of its own in
 * the data folder, beside the database, which is good for development and protects nothing.
 *
 * @param {Record<string, string | undefined>} env
 * @param {string} dataDir
 * @param {(line: string) => void} [log]
 */
export function dataKey(env, dataDir, log = () => {}) {
  if (env.DATA_KEY?.trim()) return parseKey(env.DATA_KEY);
  if (env.NODE_ENV === "production") {
    throw new Error("DATA_KEY is not set: it encrypts the contact details in the database (openssl rand -base64 32)");
  }
  const file = join(dataDir, "data.key");
  mkdirSync(dataDir, { recursive: true });
  try {
    writeFileSync(file, `${randomBytes(32).toString("base64")}\n`, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
  }
  log(`DATA_KEY is not set: using the development key in ${file}`);
  return parseKey(readFileSync(file, "utf8"), file);
}

/** @param {Buffer} key  32 bytes */
export function createCipher(key) {
  // One key for each use, both derived from the one that is configured.
  const subkey = (/** @type {string} */ use) => Buffer.from(hkdfSync("sha256", key, "", `drone-delights ${use}`, 32));
  const encryption = subkey("encryption");
  const lookup = subkey("lookup");
  const hash = (/** @type {string} */ value) => createHmac("sha256", lookup).update(value).digest("hex");

  /** The bytes, encrypted: the nonce, the tag and the ciphertext. */
  function seal(/** @type {Buffer} */ bytes) {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", encryption, iv);
    const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }

  /** What `seal` was given. Throws with another key, or when a byte has been changed. */
  function unseal(/** @type {Buffer} */ sealed) {
    const decipher = createDecipheriv("aes-256-gcm", encryption, sealed.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAuthTag(sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
  }

  return {
    seal,
    unseal,
    /** A value as its column holds it. An empty one stays empty: there is nothing in it to hide. */
    encrypt: (/** @type {string} */ value) => (value === "" ? "" : VERSION + seal(Buffer.from(value)).toString("base64")),
    /** @param {string} stored */
    decrypt(stored) {
      if (stored === "") return "";
      if (!stored.startsWith(VERSION)) throw new Error("a stored value is not encrypted");
      return unseal(Buffer.from(stored.slice(VERSION.length), "base64")).toString("utf8");
    },
    /** What an e-mail address is found by. Capitals A to Z do not count, as with SQLite's lower(). */
    emailHash: (/** @type {string} */ email) => hash(email.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())),
    /** Noted in the database, so that a start with another key is refused. */
    check: hash("key check"),
  };
}

/** @typedef {ReturnType<typeof createCipher>} Cipher */
