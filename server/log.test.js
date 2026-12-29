// The line an unexpected error puts in the log: enough to find the fault, and nothing about a person.
import { describe, expect, it } from "vitest";
import { describeError } from "./log.js";

describe("describeError", () => {
  it("says the name, the code, the message and where it was thrown, on one line", () => {
    const error = Object.assign(new TypeError("cannot read\nthe total"), { code: "ERR_SQLITE_ERROR" });
    const line = describeError(error);
    expect(line).toMatch(/^TypeError ERR_SQLITE_ERROR: cannot read the total \(at .*log\.test\.js:\d+:\d+/);
    expect(line).not.toContain("\n");
    expect(line).not.toContain(process.cwd());
  });

  it("leaves out addresses, numbers and keys", () => {
    const line = describeError(new Error("no row for jane@example.com, 070-123 45 67, card 4242, sk_test_51Habcdefgh1234567890"));
    expect(line).toContain("no row for …, …, card …, …");
    expect(line).not.toMatch(/jane|4242|sk_test/);
  });

  it("does not take a line of the message for a place, and cuts a long message", () => {
    const line = describeError(new Error(`first\n    at jane@example.com ${"long ".repeat(100)}`));
    expect(line).not.toContain("jane");
    expect(line.length).toBeLessThan(600);
  });

  it("says no more than that about something that is not an Error", () => {
    expect(describeError("jane@example.com")).toBe("error");
  });
});
