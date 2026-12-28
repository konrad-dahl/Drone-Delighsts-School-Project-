// Whether this browser counts as signed in, read from Clerk's cookies without loading Clerk: __client_uat above 0 (the
// time of the last sign-in change, shared by the sites on this domain; 0 means signed out) or a __session cookie.

/** @param {string} cookies  what document.cookie holds */
export function hasSession(cookies) {
  return cookies.split(";").some((pair) => {
    const [name, value = ""] = pair.trim().split("=");
    if (name === "__client_uat") return Number(value) > 0;
    return name === "__session" && value !== "";
  });
}
