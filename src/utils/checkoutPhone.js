/**
 * The Swish number follows the delivery phone number on the checkout, so a number typed once is not typed twice.
 * It starts as the delivery number and changes with it on every keystroke, until the visitor types a number of their
 * own into the Swish field; from then on it is theirs and the delivery number no longer touches it. Emptying the
 * Swish field hands it back to the delivery number. What the Swish field holds is what the order saves.
 *
 * @template {{ phone: string, swishPhone: string }} Form
 * @param {Form} form
 * @param {boolean} ownSwish
 * @param {string} name  the field that changed
 * @param {string} value
 */
export function followPhone(form, ownSwish, name, value) {
  const next = { ...form, [name]: value };
  let own = ownSwish;
  if (name === "swishPhone") own = value.trim() !== "";
  if (name === "phone" && !own) next.swishPhone = value;
  return { form: next, ownSwish: own };
}
