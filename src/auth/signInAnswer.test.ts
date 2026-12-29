// Only the API's own refusal reads as one: a slow or broken API must not be reported as a refused sign-in.
import { describe, expect, it } from "vitest";
import { signInAnswer } from "./signInAnswer";

const answering = (status: number) => async () => new Response(JSON.stringify({ email: "jane@example.com" }), { status });

describe("signInAnswer", () => {
  it.each([
    [200, "linked"],
    [401, "refused"],
    [403, "refused"],
    [500, "failed"],
    [502, "failed"],
    [503, "failed"],
  ])("reads a %i as %s", async (status, read) => {
    expect(await signInAnswer(answering(status), "/api/users/me")).toBe(read);
  });

  it("reads no answer at all as failed", async () => {
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await signInAnswer(down, "/api/users/me")).toBe("failed");
  });
});
