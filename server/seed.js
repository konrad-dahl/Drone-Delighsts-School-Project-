// The two seed files, read once: the menu and the demo people (also read by the front end's demo sign-in).
import { readFileSync } from "node:fs";

const read = (/** @type {string} */ name) => JSON.parse(readFileSync(new URL(`./seed/${name}`, import.meta.url), "utf8"));

/** @typedef {{ id: number, name: string, category: string, price: number, image: string, description: string }} Product */
/** @typedef {{ email: string, name: string, profile: Partial<import("./rules.js").Delivery> | null }} DemoPerson */

/** @type {Product[]} */
export const products = read("products.json");
/** @type {DemoPerson[]} */
export const demoPeople = read("demo-people.json");
