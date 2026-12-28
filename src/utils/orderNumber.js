/** The order number a person sees: the order's numeric id, at least four digits ("0042"). The uuid stays in the API. */
export const orderNumber = (/** @type {number | string} */ id) => String(id).padStart(4, "0");
