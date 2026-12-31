// File: src/pages/ConfirmationPage.jsx
// One order, as the API has it. It is also where Stripe sends the customer back to (?order=uuid), and it only shows:
// coming back says nothing about money, so the page reads the order's state, which the webhook sets.

import { useEffect, useState } from "react";
import OrderNumber from "../components/OrderNumber";
import OrderSteps from "../components/OrderSteps";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import { getOrder } from "../api/orderService";
import { useRequireAuth } from "../auth/useRequireAuth";
import { SignInWaiting } from "../auth/SignInUnavailable";
import { useSignInStalled } from "../auth/useSignInStalled";
import { forgetPlacedOrder, placedOrder } from "../utils/placedOrder";
import { clearPaidCart } from "../utils/cartService";
import { canChange, isPayable, stateText } from "../utils/orderState";
import { useKeepAsking } from "../utils/useKeepAsking";

/** The states of an order that has been paid for and is on its way or there. */
const PAID_STATES = ["paid", "preparing", "in_flight", "delivered"];

const ConfirmationPage = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params] = useSearchParams();
  const returned = params.get("order");
  const uuid = returned ?? state?.uuid;
  // The order the checkout has just placed is shown whatever the sign-in says.
  const [placed] = useState(() => placedOrder(uuid));
  useEffect(() => forgetPlacedOrder, []);
  const { status, authFetch } = useRequireAuth(lang, "profile", !placed);
  const stalled = useSignInStalled();
  // How many times the person has asked again, and whether the answer to the latest is still on its way.
  const [asked, setAsked] = useState(0);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  const [order, setOrder] = useState(placed);

  const show = (/** @type {import("../../server/data.js").Order | null} */ data) => {
    if (!data) return navigate(routes[lang].home);
    setOrder(data);
    setAsking(false);
    if (data.payment.method === "stripe" && PAID_STATES.includes(data.state)) clearPaidCart(data.uuid);
  };

  useEffect(() => {
    if (status === "loading" || status === "signedOut") return;
    if (!uuid) {
      navigate(routes[lang].home);
      return;
    }
    // Kept in the history entry in place of the query, so that the language switch and a reload still know the order.
    if (returned) navigate(routes[lang].confirmation, { replace: true, state: { uuid } });
    getOrder(authFetch, uuid)
      .then(show)
      .catch(() => {
        // The order was sent, so the page stays and says what it could not do. One that is on the screen stays there.
        setFailed(true);
        setAsking(false);
      });
    // `returned` is left out on purpose: taking the query away is no reason to read the order again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, authFetch, uuid, navigate, lang, asked]);

  // While the order can still change, the page asks again by itself and changes with it.
  useKeepAsking(
    async () => {
      const data = await getOrder(authFetch, uuid);
      if (data) show(data);
    },
    status === "signedIn" && order !== null && canChange(order),
  );

  const askAgain = () => {
    setAsking(true);
    setAsked(asked + 1);
  };

  if (!order) {
    if (status === "loading") return <SignInWaiting lang={lang} title={t.confirmation.pageName} stalled={stalled} />;
    if (!failed) return null;
    return (
      <div className="page confirmation">
        <h1 className="page-title">{t.confirmation.loadFailedTitle}</h1>
        <p className="page-lede" role="alert">
          {t.confirmation.loadFailedText}
        </p>
        <div className="confirmation-actions">
          <button type="button" className="btn btn-primary btn-large" disabled={asking} onClick={askAgain}>
            {asking ? t.confirmation.checking : t.checkout.tryAgain}
          </button>
          <Link className="btn btn-quiet btn-large" to={r.profile}>
            {t.confirmation.viewOrders}
          </Link>
        </div>
      </div>
    );
  }

  const { delivery, deliveryNote, items, total, payment, id: orderId } = order;
  const { fullName, streetAddress, apartment, city, postalCode, phone } = delivery;

  // A simulated payment is settled as the order is placed; one on Stripe's page can be in any state.
  const stripe = payment.method === "stripe";
  const unpaid = stripe && !PAID_STATES.includes(order.state);
  const [title, lede] = !unpaid
    ? [t.confirmation.thankYouTitle, t.confirmation.successMessage]
    : order.expired
      ? [t.confirmation.expiredTitle, t.profile.expiredNote]
      : order.state === "payment_failed"
        ? [t.confirmation.failedTitle, t.confirmation.failedText]
        : order.state === "cancelled"
          ? [t.confirmation.cancelledTitle, t.confirmation.cancelledText]
          : order.state === "refunded"
            ? [t.confirmation.refundedTitle, t.confirmation.refundedText]
            : order.state === "refund_failed"
              ? [t.confirmation.refundFailedTitle, t.confirmation.refundFailedText]
              : [t.confirmation.waitingTitle, t.confirmation.waitingText];
  // Such an order is paid from the account page, so that is where the page leads.
  const payable = isPayable(order);

  return (
    <div className="page confirmation">
      <div className="confirmation-top">
        {/* The landing pad with its tick is for an order that is paid. */}
        {!unpaid && (
          <div className="pad" data-land aria-hidden="true">
            <div className="pad-disc" />
            <div className="pad-ring" />
            <div className="pad-ticks" />
            <div className="pad-mark">
              <svg viewBox="0 0 24 24">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </div>
          </div>
        )}
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-lede">{lede}</p>
          <p className="order-id">
            <OrderNumber id={orderId} label={t.confirmation.orderIdLabel} size="lg" />
          </p>
          {/* Read out when it changes. */}
          <p className="confirmation-state" role="status">
            <span className="muted">{t.profile.status}</span> {stateText(order, t)}
          </p>
          <OrderSteps order={order} lang={lang} />
          <div className="confirmation-actions">
            {!payable && (
              <Link className="btn btn-primary btn-large" to={order.expired ? r.menu : r.home}>
                {order.expired ? t.cart.goToMenu : t.confirmation.goHome}
              </Link>
            )}
            <Link className={`btn btn-large ${payable ? "btn-primary" : "btn-quiet"}`} to={r.profile}>
              {t.confirmation.viewOrders}
            </Link>
          </div>
        </div>
      </div>

      <div className="confirmation-grid">
        <section className="confirmation-block">
          <h2>{t.confirmation.shippingTitle}</h2>
          <p>{fullName}</p>
          <p>
            {streetAddress}
            {apartment ? `, ${apartment}` : ""}
          </p>
          <p>
            {postalCode} {city}
          </p>
          <p>
            <span className="muted">{t.confirmation.phoneLabel}</span> {phone}
          </p>
          {deliveryNote && (
            <p>
              <span className="muted">{t.confirmation.noteLabel}</span> {deliveryNote}
            </p>
          )}
        </section>

        <section className="confirmation-block">
          <h2>{t.confirmation.orderDetailsTitle}</h2>
          <ul className="summary-lines">
            {items.map((item) => (
              <li key={item.productId}>
                <span>
                  {item.name} <span className="muted">&times; {item.quantity}</span>
                </span>
                <span className="price">
                  {t.price(item.price * item.quantity)}
                </span>
              </li>
            ))}
          </ul>
          <p className="confirmation-total">
            <span>{t.confirmation.totalLabel}</span>
            <strong>{t.price(total)}</strong>
          </p>
        </section>

        <section className="confirmation-block">
          <h2>{t.confirmation.paymentMethodTitle}</h2>
          {payment.method === "card" ? (
            <p>{t.confirmation.cardEndingLabel(payment.cardLast4)}</p>
          ) : payment.method === "swish" ? (
            <p>
              <span className="muted">{t.confirmation.swishPhoneLabel}</span> {payment.swishPhone}
            </p>
          ) : (
            <p>{t.confirmation.stripeMethod}</p>
          )}
          {!unpaid && <p className="form-note demo-note">{stripe ? t.confirmation.stripeDemoNote : t.confirmation.demoNote}</p>}
        </section>
      </div>
    </div>
  );
};

export default ConfirmationPage;
