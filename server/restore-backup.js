// Turns the copy that was taken before the contact details were encrypted back into a database file, with the DATA_KEY
// it was made with:  DATA_KEY=... node server/restore-backup.js <copy.enc> <new.db>
// The new file holds the contact details readable, as the code from before the encryption had them.
import { readFileSync, writeFileSync } from "node:fs";
import { createCipher, parseKey } from "./cipher.js";

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error("usage: node server/restore-backup.js <copy.enc> <new.db>");
  process.exit(2);
}
try {
  const cipher = createCipher(parseKey(process.env.DATA_KEY ?? ""));
  // "wx": a database that is there already is never written over.
  writeFileSync(to, cipher.unseal(readFileSync(from)), { flag: "wx", mode: 0o600 });
  console.log(`restored ${to}`);
} catch (error) {
  console.error(`not restored: ${error instanceof Error ? error.message : "error"}`);
  process.exit(1);
}
