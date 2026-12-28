// Sign-in: the shared Clerk kit's Node part (`createNodeAuth`; the contract is docs/CONTRACT.md in the kit) does the work: the
// session token from `Authorization: Bearer` or the `__session` cookie, Bearer first, verified against the instance's key set,
// and the Clerk user mapped onto a row of the users table (by Clerk id, then by verified e-mail, else a new row). This file
// adds what is the project's own: the demo people and the view of the users table the kit needs.
// Demo mode (AUTH_MODE=demo) takes the identity from the X-Demo-User header or the demo_user cookie instead and never calls Clerk.
import { cookieValue, createNodeAuth } from "@konrad-dahl/clerk-kit/node";
import { demoPeople as defaultDemoPeople } from "./seed.js";

/** @typedef {ReturnType<import("./data.js").createData>} Data */
/** @typedef {import("./data.js").User} User */
/** @typedef {import("./seed.js").DemoPerson} DemoPerson */

const DEMO_PREFIX = "demo:";

/**
 * Writes the demo people into the users table (demo mode only); a person who deleted the account is written again on the next request.
 *
 * @param {Data} data
 * @param {DemoPerson[]} [people]
 */
export function seedDemoPeople(data, people = defaultDemoPeople) {
  for (const person of people) ensureDemoUser(data, person);
}

/**
 * @param {Data} data
 * @param {DemoPerson} person
 */
function ensureDemoUser(data, person) {
  const existing = data.users.findByEmail(person.email);
  if (existing) return existing;
  const created = data.users.create({
    clerkId: `${DEMO_PREFIX}${person.email.split("@")[0]}`,
    email: person.email,
    name: person.name,
  });
  return person.profile ? data.updateProfile(created.id, person.profile) : created;
}

/**
 * The users table as the kit's store, whose methods answer with a promise.
 *
 * @param {Data["users"]} users
 * @returns {import("@konrad-dahl/clerk-kit/core").AppUserStore<User>}
 */
const kitStore = (users) => ({
  findByClerkId: async (clerkId) => users.findByClerkId(clerkId),
  findByEmail: async (email) => users.findByEmail(email),
  clerkIdOf: users.clerkIdOf,
  linkClerkId: async (user, clerkId) => users.linkClerkId(user, clerkId),
  create: async (input) => users.create(input),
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
  const node = createNodeAuth({
    store: kitStore(data.users),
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
        return person ? ensureDemoUser(data, person) : null;
      },
    },
  });
  if (node.mode === "demo") seedDemoPeople(data, demoPeople);

  return {
    mode: node.mode,
    allowedOrigins: node.allowedOrigins,

    /** The signed-in person's row, or null for an anonymous or refused request. Throws AuthError("unavailable" | "config") when Clerk is needed and out of reach. */
    authenticate: (/** @type {import("node:http").IncomingMessage} */ req) => node.authenticate(req.headers),

    /** Deletes the person's Clerk user (contract section 10). Demo people have none. Throws AuthError when Clerk refuses or is unreachable. */
    deleteIdentity: (/** @type {User} */ user) => node.deleteIdentity(user.clerkId),

    /** Contract section 7: can this process reach the instance's key set. */
    health: () => node.health(),
  };
}
