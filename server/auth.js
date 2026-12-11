// Sign-in, composed from the shared Clerk kit's `core` (the contract is docs/CONTRACT.md in the kit): the session token
// comes from `Authorization: Bearer` or the `__session` cookie, Bearer first; it is verified against the instance's
// key set; the Clerk user is mapped onto a row of the users table (by Clerk id, then by verified e-mail, else a new
// row). Demo mode (AUTH_MODE=demo) takes the identity from the X-Demo-User header or the demo_user cookie instead
// and never calls Clerk.
import {
  AuthError,
  clerkReachable,
  deleteClerkUser,
  readConfig,
  remoteKeys,
  resolveAppUser,
  verifySessionToken,
} from "@konrad-dahl/clerk-kit/core";
import { cookie } from "./http.js";
import { demoPeople as defaultDemoPeople } from "./seed.js";

const DEMO_PREFIX = "demo:";

/** Contract section 3: the primary e-mail and whether Clerk has verified it, and a display name. */
function profileFrom(user) {
  const primary = typeof user?.primary_email_address_id === "string" ? user.primary_email_address_id : null;
  const address = Array.isArray(user?.email_addresses) ? user.email_addresses.find((a) => a?.id === primary) : null;
  const name = user?.first_name || user?.username || null;
  return {
    email: typeof address?.email_address === "string" ? address.email_address : null,
    emailVerified: address?.verification?.status === "verified",
    name: typeof name === "string" ? name : null,
  };
}

function bearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/** Writes the demo people into the users table (demo mode only); a person who deleted the account is written again on the next request. */
export function seedDemoPeople(data, people = defaultDemoPeople) {
  for (const person of people) ensureDemoUser(data, person);
}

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
 * @param {object} options
 * @param {ReturnType<import("./data.js").createData>} options.data
 * @param {Record<string, string | undefined>} [options.env]
 * @param {typeof fetch} [options.fetchImpl]  replaces fetch for the profile call, the deletion and the health check (tests)
 * @param {import("jose").JWTVerifyGetKey} [options.keys]  replaces the instance's key set (tests)
 * @param {Date} [options.now]  a fixed clock (tests)
 * @param {(line: string) => void} [options.log]  receives a code and never a token or personal data
 */
export function createAuth({ data, env = process.env, fetchImpl = fetch, keys, now, log = () => {}, demoPeople = defaultDemoPeople }) {
  // Throws AuthError("config") for a missing key, an empty origin list in production, or demo mode in production without AUTH_DEMO_IN_PRODUCTION=yes.
  const config = readConfig(env);
  const isDemo = config.mode === "demo";
  const jwks = isDemo ? null : (keys ?? remoteKeys(config.frontendApi));
  if (isDemo) seedDemoPeople(data, demoPeople);

  const store = data.users;

  async function fetchProfile(clerkId) {
    if (!env.CLERK_SECRET_KEY) throw new AuthError("config", "CLERK_SECRET_KEY is not set");
    let response;
    try {
      response = await fetchImpl(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkId)}`, {
        headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}`, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new AuthError("unavailable", `Clerk could not be reached: ${error instanceof Error ? error.name : "error"}`);
    }
    if (!response.ok) throw new AuthError("unavailable", `Clerk answered HTTP ${response.status}`);
    try {
      return profileFrom(await response.json());
    } catch {
      throw new AuthError("unavailable", "Clerk answered with something that is not a user");
    }
  }

  function demoUser(req) {
    const raw = req.headers["x-demo-user"] ?? cookie(req, "demo_user");
    if (typeof raw !== "string") return null;
    const email = raw.trim().toLowerCase();
    const person = demoPeople.find((p) => p.email === email);
    return person ? ensureDemoUser(data, person) : null;
  }

  async function clerkUser(req) {
    const token = bearerToken(req) ?? cookie(req, "__session");
    if (!token) return null;
    let session;
    try {
      session = await verifySessionToken(token, {
        issuer: config.frontendApi,
        allowedOrigins: config.allowedOrigins,
        keys: jwks,
        now,
      });
    } catch (error) {
      if (error instanceof AuthError && error.code === "unavailable") throw error;
      log(`refused ${error instanceof AuthError ? error.code : "error"}`);
      return null;
    }
    const result = await resolveAppUser(session.sub, () => fetchProfile(session.sub), store);
    if (result.kind === "refused") {
      log(`refused ${result.reason}`);
      return null;
    }
    return result.user;
  }

  return {
    mode: config.mode,
    allowedOrigins: config.allowedOrigins,

    /** The signed-in person's row, or null for an anonymous or refused request. Throws AuthError("unavailable" | "config") when Clerk is needed and out of reach. */
    authenticate: (req) => (isDemo ? Promise.resolve(demoUser(req)) : clerkUser(req)),

    /** Deletes the person's Clerk user (contract section 10). Demo people have none. Throws AuthError when Clerk refuses or is unreachable. */
    async deleteIdentity(user) {
      if (isDemo || !user.clerkId || user.clerkId.startsWith(DEMO_PREFIX)) return;
      await deleteClerkUser(user.clerkId, { secretKey: env.CLERK_SECRET_KEY, fetch: fetchImpl });
    },

    /** Contract section 7: can this process reach the instance's key set. */
    async health() {
      if (isDemo) return { ok: true, ms: 0, mode: "demo" };
      return { ...(await clerkReachable(config.frontendApi, 3000, fetchImpl)), mode: "clerk" };
    },
  };
}
