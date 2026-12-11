// Which sign-in the build runs. "clerk" is the real sign-in through Clerk; "demo" (VITE_AUTH_MODE=demo) takes one
// of a few demo people from the API's demo mode, with no call to Clerk. It exists for previews and tests.
export const AUTH_MODE = import.meta.env.VITE_AUTH_MODE === "demo" ? "demo" : "clerk";
export const IS_DEMO = AUTH_MODE === "demo";
