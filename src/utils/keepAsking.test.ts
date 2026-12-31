// The asking behind the confirmation and the account page: its pace, that a hidden tab asks nothing, that it stops, and
// that an answer from before a cancellation is not used.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_WAIT_MS, keepAsking, LONGEST_WAIT_MS } from "./keepAsking";
import { latestAnswers } from "./latestAnswers";

/** A document that can be hidden. */
class Page extends EventTarget {
  hidden = false;
  show(seen: boolean) {
    this.hidden = !seen;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

let page: Page;
let asked: number[];
const ask = async () => void asked.push(Date.now());

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  page = new Page();
  asked = [];
});
afterEach(() => vi.useRealTimers());

describe("keepAsking", () => {
  it("asks soon at first, then slower and slower, and never slower than half a minute", async () => {
    const stop = keepAsking(ask, page);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const waits = asked.map((at, i) => at - (asked[i - 1] ?? 0));
    expect(waits[0]).toBe(FIRST_WAIT_MS);
    expect(waits).toEqual([...waits].sort((a, b) => a - b));
    expect(waits.at(-1)).toBe(LONGEST_WAIT_MS);
    stop();
  });

  it("asks nothing in a hidden tab, and at once when it is seen again", async () => {
    const stop = keepAsking(ask, page);
    await vi.advanceTimersByTimeAsync(60_000);
    page.show(false);
    const before = asked.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(asked).toHaveLength(before);
    page.show(true);
    expect(asked).toHaveLength(before + 1);
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(asked).toHaveLength(before + 2);
    stop();
  });

  it("starts with nothing in a tab that opens hidden", async () => {
    page.hidden = true;
    const stop = keepAsking(ask, page);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
    page.show(true);
    expect(asked).toHaveLength(1);
    stop();
  });

  it("stops for good, also while a question is on its way", async () => {
    let answer = () => {};
    let questions = 0;
    const stop = keepAsking(() => {
      questions++;
      return new Promise<void>((resolve) => (answer = resolve));
    }, page);
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    // One at a time: a slow answer is waited for, and a tab that is seen again does not ask beside it.
    page.show(false);
    page.show(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(questions).toBe(1);
    stop();
    answer();
    page.show(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(questions).toBe(1);
  });

  it("goes on after a question that failed", async () => {
    let questions = 0;
    const stop = keepAsking(async () => {
      questions++;
      throw new Error("no answer");
    }, page);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(questions).toBeGreaterThan(3);
    stop();
  });
});

describe("latestAnswers", () => {
  it("drops an answer that was asked for before a change, and takes one asked for after it", async () => {
    const answers = latestAnswers();
    const used: string[] = [];
    const use = (answer: string) => void used.push(answer);
    let answer = (_: string) => {};
    const late = answers.ask(() => new Promise<string>((resolve) => (answer = resolve)), use);
    answers.changed();
    answer("before the cancellation");
    await late;
    expect(used).toEqual([]);
    await answers.ask(async () => "after it", use);
    expect(used).toEqual(["after it"]);
  });
});
