// The way an order has come so far: each step with its time, in the order they happened.
import { dictionary } from "../i18n/dictionary";

/** @typedef {import("../../server/data.js").Order} Order */

const OrderSteps = (/** @type {{ order: Order, lang: import("../i18n/dictionary").Lang }} */ { order, lang }) => {
  const t = dictionary[lang].profile;
  const time = new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  /** A step is something that happened, so an order that began to wait for its payment was placed, or tried again. */
  const nameOf = (/** @type {Order["state"]} */ state, /** @type {number} */ index) => {
    if (state === "awaiting_payment") return index === 0 ? t.steps.placed : t.steps.newTry;
    return state === "payment_failed" ? t.steps.notPaid : t.states[state];
  };
  return (
    <ol className="order-steps" aria-label={t.steps.aria}>
      {order.steps.map(({ state, at }, index) => (
        <li key={index}>
          <span>{nameOf(state, index)}</span> <time dateTime={at}>{time.format(new Date(at))}</time>
        </li>
      ))}
    </ol>
  );
};

export default OrderSteps;
