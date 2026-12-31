// What is typed into the checkout before the sign-in: kept in the tab, joined with the saved details, and taken out.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetDraft, keepDraft, readDraft, startingForm, type Draft } from "./checkoutDraft";

const saved = {
  fullName: "Maya Pilot",
  phone: "0701112233",
  streetAddress: "Sparad gata 1",
  apartment: "4A",
  postalCode: "111 11",
  city: "Lund",
};
const empty = { fullName: "", phone: "", streetAddress: "", apartment: "", postalCode: "", city: "", deliveryNote: "", cardLast4: "", swishPhone: "" };
const draft = (form: Partial<Draft["form"]>, rest: Partial<Draft> = {}): Draft => ({
  form: { ...empty, ...form },
  ownSwish: false,
  method: "card",
  ...rest,
});

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});

describe("the draft in the tab", () => {
  it("comes back as it was typed, once it is forgotten not at all", () => {
    expect(readDraft()).toBeNull();
    const typed = draft({ fullName: "Jane", deliveryNote: "Ring twice" }, { ownSwish: true, method: "swish" });
    keepDraft(typed);
    expect(readDraft()).toEqual(typed);
    forgetDraft();
    expect(readDraft()).toBeNull();
  });

  it("reads what is not a draft as nothing typed", () => {
    for (const stored of ["not json", "null", "7"]) {
      sessionStorage.setItem("drone-checkout", stored);
      expect(readDraft(), stored).toBeNull();
    }
    sessionStorage.setItem("drone-checkout", JSON.stringify({ form: { city: 7 }, method: "gold" }));
    expect(readDraft()).toEqual(draft({}));
  });

  it("does without in a browser that blocks the storage", () => {
    vi.stubGlobal("sessionStorage", undefined);
    keepDraft(draft({ city: "Lund" }));
    expect(readDraft()).toBeNull();
    forgetDraft();
  });
});

describe("the form after the sign-in", () => {
  it("is the saved details when nothing was typed", () => {
    expect(startingForm(saved, null)).toEqual({ ...saved, deliveryNote: "", cardLast4: "", swishPhone: saved.phone });
    expect(startingForm(saved, draft({}))).toEqual(startingForm(saved, null));
    expect(startingForm(null, null)).toEqual(empty);
  });

  it("puts what was typed over the saved details, and never mixes two addresses", () => {
    const form = startingForm(saved, draft({ streetAddress: "Ny gata 2", city: "Malmö", deliveryNote: "Ring twice" }));
    expect(form).toMatchObject({
      fullName: saved.fullName,
      phone: saved.phone,
      streetAddress: "Ny gata 2",
      apartment: "",
      postalCode: "",
      city: "Malmö",
      deliveryNote: "Ring twice",
    });
  });

  it("lets the Swish number follow the phone unless one of its own was typed", () => {
    expect(startingForm(saved, draft({ phone: "0709998877", swishPhone: "0709998877" })).swishPhone).toBe("0709998877");
    expect(startingForm(saved, draft({ swishPhone: "0735556677" }, { ownSwish: true })).swishPhone).toBe("0735556677");
  });
});
