// Sign-in: the shared Clerk kit's Node part (`createNodeAuth`; the contract is docs/CONTRACT.md in the kit) does the work: the
// session token from `Authorization: Bearer` or the `__session` cookie, Bearer first, verified against the instance's key set,
// and the Clerk user mapped onto a row of the users table (by Clerk id, then by verified e-mail, else a new person). This file
// adds what is the project's own: the demo people and the view of the users table the kit needs.
// Signing in writes no new row. A person the table does not know is held in memory until they save their profile or place
// an order (`ensureRow`), so a visitor who only browses leaves nothing behind.
// Demo mode (AUTH_MODE=demo) takes the identity from the X-Demo-User header or the demo_user cookie instead and never calls Clerk.
import { cookieValue, createNodeAuth } from "@konrad-dahl/clerk-kit/node";
import { newUser } from "./data.js";
import { demoPeople as defaultDemoPeople } from "./seed.js";

/** @typedef {ReturnType<import("./data.js").createData>} Data */
/** @typedef {import("./data.js").User} User */
/** @typedef {import("./data.js").NewUser} NewUser */
/** @typedef {import("./data.js").Person} Person */
/** @typedef {import("./seed.js").DemoPerson} DemoPerson */

const DEMO_PREFIX = "demo:";

/** How long Clerk's answer about a person with no row is kept. */
export const NEW_PERSON_TTL_MS = 60_000;

const demoClerkId = (/** @type {DemoPerson} */ person) => `${DEMO_PREFIX}${person.email.split("@")[0]}`;

/**
 * Writes the demo people into the users table at start (demo mode only). One who deletes their data stays without a row,
 * like anyone new, until they save or order again.
 *
 * @param {Data} data
 * @param {DemoPerson[]} [people]
 */
export function seedDemoPeople(data, people = defaultDemoPeople) {
  for (const person of people) {
    if (data.users.findByEmail(person.email)) continue;
    const created = data.users.create({ clerkId: demoClerkId(person), email: person.email, name: person.name });
    if (person.profile) data.updateProfile(created.id, person.profile);
  }
}

/** People who are signed in and have no row, by Clerk id, so that not every request of theirs asks Clerk. */
function createNewPeople() {
  /** @type {Map<string, { user: NewUser, until: number }>} oldest first: every entry lives equally long */
  const entries = new Map();
  return {
    get(/** @type {string} */ clerkId) {
      const entry = entries.get(clerkId);
      return entry && Date.now() < entry.until ? entry.user : null;
    },
    add(/** @type {NewUser} */ user) {
      const now = Date.now();
      for (const [clerkId, entry] of entries) {
        if (now < entry.until) break;
        entries.delete(clerkId);
      }
      entries.delete(user.clerkId);
      entries.set(user.clerkId, { user, until: now + NEW_PERSON_TTL_MS });
      return user;
    },
    forget: (/** @type {string} */ clerkId) => entries.delete(clerkId),
  };
}

/**
 * The users table as the kit's store, whose methods answer with a promise. `create` writes no row: the new person is
 * kept in `newPeople`, where the next request finds them without the kit asking Clerk for the profile again.
 *
 * @param {Data["users"]} users
 * @param {ReturnType<typeof createNewPeople>} newPeople
 * @returns {import("@konrad-dahl/clerk-kit/core").AppUserStore<Person>}
 */
const kitStore = (users, newPeople) => ({
  findByClerkId: async (clerkId) => users.findByClerkId(clerkId) ?? newPeople.get(clerkId),
  findByEmail: async (email) => users.findByEmail(email),
  clerkIdOf: users.clerkIdOf,
  // Only a row found by e-mail is linked, never a new person.
  linkClerkId: async (user, clerkId) => users.linkClerkId(/** @type {User} */ (user), clerkId),
  create: async (input) => newPeople.add(newUser(input)),
});

/**
 * @param {object} options
 * @param {Data} options.data
 * @param {Record<string, string | undefined>} [options.env]
 * @param {typeof fetch} [options.fetchImpl]  replaces fetch for the profile call, the deletion and the health check (tests)
 * @param {import("jose").JWTVerifyGetKey} [options.keys]  replaces the instance's key set (tests)
 * @param {Date} [options.now]  a fixed clock (tests)
 * @param {(line: string) => void} [options.log]  receives a code and never a token or personal data
 * @param {DemoPerson[]} [options.demoPeople]
 */
export function createAuth({ data, env = process.env, fetchImpl, keys, now, log = () => {}, demoPeople = defaultDemoPeople }) {
  // Throws AuthError("config") for a missing key, an empty origin list in production, or demo mode in production without AUTH_DEMO_IN_PRODUCTION=yes.
  const newPeople = createNewPeople();
  const node = createNodeAuth({
    store: kitStore(data.users, newPeople),
    env,
    fetch: fetchImpl,
    keys,
    now,
    log: (event, details) => log(`${event} ${details.reason}`),
    demo: {
      async resolve(headers) {
        const raw = headers.get("x-demo-user") ?? cookieValue(headers, "demo_user");
        if (typeof raw !== "string") return null;
        const email = raw.trim().toLowerCase();
        const person = demoPeople.find((p) => p.email === email);
        if (!person) return null;
        return data.users.findByEmail(person.email) ?? newUser({ clerkId: demoClerkId(person), email: person.email, name: person.name });
      },
    },
  });
  if (node.mode === "demo") seedDemoPeople(data, demoPeople);

  return {
    mode: node.mode,
    allowedOrigins: node.allowedOrigins,

    /** The signed-in person (their row, or a NewUser while they have none), or null for an anonymous or refused request. Throws AuthError("unavailable" | "config") when Clerk is needed and out of reach. */
    authenticate: (/** @type {import("node:http").IncomingMessage} */ req) => node.authenticate(req.headers),

    /**
     * The person's row, written now if they have none: for a saved profile and for an order.
     *
     * @param {Person} person
     * @returns {User}
     */
    ensureRow(person) {
      if (person.id !== null) return person;
      // Forgotten even when the write fails, so that the next request asks the kit afresh.
      newPeople.forget(person.clerkId);
      // Another request of theirs may have written the row since this one was authenticated.
      return data.users.findByClerkId(person.clerkId) ?? data.users.create(person);
    },

    /** Drops what is kept in memory about a person, when their data is deleted. */
    forget(/** @type {Person} */ person) {
      if (person.clerkId) newPeople.forget(person.clerkId);
    },

    /** Deletes the person's Clerk user (contract section 10). Demo people have none. Throws AuthError when Clerk refuses or is unreachable. */
    deleteIdentity: (/** @type {Person} */ user) => node.deleteIdentity(user.clerkId),

    /** Contract section 7: can this process reach the instance's key set. */
    health: () => node.health(),
  };
}
