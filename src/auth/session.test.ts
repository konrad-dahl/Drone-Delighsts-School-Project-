// The cookie rule that decides whether Clerk is loaded outside the login page.
import { describe, expect, it } from "vitest";
import { hasSession } from "./session";

describe("a browser counts as signed in", () => {
  it.each(["__client_uat=1798459200", "theme=dark; __client_uat=1798459200", "__session=a.b.c"])("with %s", (cookies) => {
    expect(hasSession(cookies)).toBe(true);
  });

  it.each(["", "__client_uat=0", "__client_uat=", "__session=", "demo_user=jane@example.com", "not__session=x"])(
    "not with %j",
    (cookies) => {
      expect(hasSession(cookies)).toBe(false);
    },
  );
});
