import { describe, expect, it } from "vitest";
import { followPhone } from "./checkoutPhone";

const start = { phone: "", swishPhone: "" };

describe("the Swish number follows the delivery phone number", () => {
  it("copies the delivery number into the Swish field as it is typed", () => {
    let s = { form: start, ownSwish: false };
    for (const v of ["0", "07", "0701", "0701234567"]) s = followPhone(s.form, s.ownSwish, "phone", v);
    expect(s.form.swishPhone).toBe("0701234567");
    expect(s.ownSwish).toBe(false);
  });

  it("keeps a number the visitor typed into the Swish field, whatever the delivery number does after", () => {
    let s = followPhone(start, false, "phone", "0701234567");
    s = followPhone(s.form, s.ownSwish, "swishPhone", "0739998877");
    s = followPhone(s.form, s.ownSwish, "phone", "0701234568");
    expect(s.form).toEqual({ phone: "0701234568", swishPhone: "0739998877" });
    expect(s.ownSwish).toBe(true);
  });

  it("hands an emptied Swish field back to the delivery number", () => {
    let s = followPhone({ phone: "0701234567", swishPhone: "0739998877" }, true, "swishPhone", "");
    expect(s.ownSwish).toBe(false);
    s = followPhone(s.form, s.ownSwish, "phone", "0701234569");
    expect(s.form.swishPhone).toBe("0701234569");
  });

  it("leaves the Swish field alone when another field changes", () => {
    const s = followPhone({ phone: "0701234567", swishPhone: "0701234567", city: "" }, false, "city", "Lund");
    expect(s.form.swishPhone).toBe("0701234567");
  });
});
