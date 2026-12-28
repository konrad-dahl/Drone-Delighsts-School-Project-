// The demo people. The list is the API's own seed file, so the page and the API cannot disagree about who exists.
// Choosing one stores their e-mail in the demo_user cookie, which the API reads in demo mode.
import people from "../../server/seed/demo-people.json";

export const demoPeople = people.map(({ email, name }) => ({ email, name }));

const COOKIE = "demo_user";

export function setDemoUser(/** @type {string} */ email) {
  document.cookie = `${COOKIE}=${encodeURIComponent(email)}; path=/; SameSite=Lax`;
}

export function clearDemoUser() {
  document.cookie = `${COOKIE}=; path=/; max-age=0; SameSite=Lax`;
}
