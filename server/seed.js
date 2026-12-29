// The two seed files, read once: the menu and the demo people (also read by the front end's demo sign-in).
import { readFileSync } from "node:fs";

const read = (/** @type {string} */ name) => JSON.parse(readFileSync(new URL(`./seed/${name}`, import.meta.url), "utf8"));

/**
 * A dish of the menu. `name` and `description` are the English ones.
 *
 * @typedef {{ id: number, name: string, nameSv: string, category: string, price: number, image: string,
 *   description: string, descriptionSv: string }} Product
 */
/** @typedef {{ email: string, name: string, profile: Partial<import("./rules.js").Delivery> | null }} DemoPerson */

/** @type {Product[]} */
export const products = read("products.json");
/** @type {DemoPerson[]} */
export const demoPeople = read("demo-people.json");
