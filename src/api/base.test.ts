// Which failed calls mean that ordering is down.
import { describe, expect, it } from "vitest";
import { ApiError, apiError, isNoAnswer } from "./base";

const failed = (status: number, body: string) => apiError(new Response(body, { status }), "Placing the order");

describe("isNoAnswer", () => {
  it("is true for no connection, no answer in time and a proxy answering for the API", async () => {
    expect(isNoAnswer(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNoAnswer(new DOMException("The operation timed out.", "TimeoutError"))).toBe(true);
    for (const status of [500, 502, 503, 504]) expect(isNoAnswer(await failed(status, "<h1>error</h1>")), `${status}`).toBe(true);
    expect(isNoAnswer(await failed(503, '{"error":"unavailable"}'))).toBe(true);
  });

  it("is false when the API answered about this request", async () => {
    expect(isNoAnswer(await failed(500, '{"error":"server_error"}'))).toBe(false);
    expect(isNoAnswer(await failed(400, '{"error":"invalid_request"}'))).toBe(false);
    expect(isNoAnswer(new ApiError("too many", 429))).toBe(false);
  });
});
