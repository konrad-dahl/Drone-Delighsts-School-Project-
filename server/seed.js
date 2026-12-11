// The two seed files, read once: the menu and the demo people (also read by the front end's demo sign-in).
import { readFileSync } from "node:fs";

const read = (name) => JSON.parse(readFileSync(new URL(`./seed/${name}`, import.meta.url), "utf8"));

export const products = read("products.json");
export const demoPeople = read("demo-people.json");
