// The privacy page's text holds with and without Stripe's keys, where a payment is real to Stripe or simulated here.
import { describe, expect, it } from "vitest";
import { privacy, stripeSection } from "./privacy";

describe.each(["sv", "en"] as const)("the privacy page in %s with Stripe's section", (lang) => {
  it("calls no payment simulated", () => {
    const sections = [...privacy[lang].sections, stripeSection[lang]];
    const text = [privacy[lang].lede, ...sections.flatMap((section) => [section.h, ...section.p])].join("\n");
    expect(text).not.toMatch(/simul/i);
  });
});
