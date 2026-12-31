// The person's own orders, newest first and open until folded away, each with where it stands now and the way there. The
// list keeps asking while an order in it can still change. An order that waits for its payment is paid from here, on that
// order's own payment page. One paid through Stripe, or waiting to be, can be cancelled until the drone takes off; a paid
// one is refunded.

import { useEffect, useRef, useState } from "react";
import ConfirmDialog from "../../components/ConfirmDialog";
import OrderNumber from "../../components/OrderNumber";
import OrderSteps from "../../components/OrderSteps";
import { useAppAuth } from "../../auth/appAuth";
import { dictionary } from "../../i18n/dictionary";
import { cancelOrder, getOrders, payOrder } from "../../api/orderService";
import { ApiError } from "../../api/base";
import { latestAnswers } from "../../utils/latestAnswers";
import { orderNumber } from "../../utils/orderNumber";
import { canChange, isPayable, stateText } from "../../utils/orderState";
import { useKeepAsking } from "../../utils/useKeepAsking";

/** @typedef {import("../../../server/data.js").Order} Order */

/** The states in which an order can still be cancelled. */
const CANCELLABLE = ["awaiting_payment", "payment_failed", "paid", "preparing"];
/** Of those, the ones that have money to send back. */
const PAID = ["paid", "preparing"];

const OrderHistory = (/** @type {{ lang: import("../../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const { authFetch } = useAppAuth();
  const [orders, setOrders] = useState(/** @type {Order[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [showOrders, setShowOrders] = useState(true);
  // The order the dialog asks about, what went wrong with cancelling it, and the one that has just been cancelled.
  const [cancelling, setCancelling] = useState(/** @type {Order | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [cancelled, setCancelled] = useState("");
  const said = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  // The order whose payment page is being opened, and what there is to say about one that was not.
  const [paying, setPaying] = useState("");
  const [payNote, setPayNote] = useState({ uuid: "", text: "", error: false });
  const [answers] = useState(latestAnswers);

  // The button that was pressed is gone, so the focus goes to what says what happened.
  useEffect(() => {
    said.current?.focus();
  }, [cancelled]);

  useEffect(() => {
    let live = true;
    answers.ask(() => getOrders(authFetch), setOrders).catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [authFetch, answers]);

  /** The list as it is now. An answer from before a cancellation is not used, so it cannot bring the order back. */
  const readAgain = () => answers.ask(() => getOrders(authFetch), setOrders);
  useKeepAsking(readAgain, orders !== null && orders.some(canChange));

  const replace = (/** @type {Order} */ answer) =>
    setOrders((list) => list && list.map((o) => (o.uuid === answer.uuid ? answer : o)));

  // Back from Stripe's page with the browser's back button, the page may be the one that was left, button and all.
  useEffect(() => {
    const back = (/** @type {PageTransitionEvent} */ e) => {
      if (e.persisted) setPaying("");
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  const dateFormat = new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", { dateStyle: "medium" });

  const paymentText = (/** @type {Order["payment"]} */ payment) => {
    if (payment.method === "card") return t.confirmation.cardEndingLabel(payment.cardLast4);
    if (payment.method === "swish") return `${t.checkout.swish} ${payment.swishPhone}`;
    return t.confirmation.stripeMethod;
  };

  /** Leaves for the payment page of this same order. No order is made here, however often the button is pressed. */
  const pay = async (/** @type {Order} */ order) => {
    if (paying) return;
    setPaying(order.uuid);
    setPayNote({ uuid: "", text: "", error: false });
    answers.changed();
    try {
      const { checkoutUrl, ...answer } = await payOrder(authFetch, order.uuid, lang);
      answers.changed();
      replace(answer);
      // The button stays busy while the browser leaves for Stripe.
      if (checkoutUrl) return window.location.assign(checkoutUrl);
      // Paid or cancelled meanwhile, which the order then says itself, or Stripe has the payment and is not done.
      if (answer.state === "awaiting_payment") setPayNote({ uuid: order.uuid, text: t.profile.payProcessing, error: false });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      // An order whose time has run out says so itself once it is read again.
      if (code !== "payment_expired") {
        const text = code === "too_many_requests" ? t.checkout.tooManyRequests : t.checkout.paymentUnavailable;
        setPayNote({ uuid: order.uuid, text, error: true });
      }
      answers.changed();
      await readAgain().catch(() => {});
    }
    setPaying("");
  };

  const cancel = async (/** @type {Order} */ order) => {
    setBusy(true);
    setCancelError("");
    setPayNote({ uuid: "", text: "", error: false });
    answers.changed();
    try {
      const answer = await cancelOrder(authFetch, order.uuid);
      answers.changed();
      replace(answer);
      setCancelled(answer.uuid);
      setCancelling(null);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === "too_late") {
        setCancelError(t.profile.cancelTooLate);
        answers.changed();
        readAgain().catch(() => {});
      } else {
        setCancelError(code === "payment_processing" ? t.profile.cancelProcessing : t.profile.cancelFailed);
      }
    } finally {
      setBusy(false);
    }
  };

  // As the list has it now: an order can be paid while the dialog is open, and is then refunded.
  const inDialog = orders?.find((order) => order.uuid === cancelling?.uuid) ?? cancelling;

  return (
    <section className="orders" aria-labelledby="orders-title">
      <div className="orders-head">
        <h2 id="orders-title">{t.profile.yourOrders}</h2>
        <button
          type="button"
          className="btn btn-quiet"
          aria-expanded={showOrders}
          aria-controls="order-list"
          onClick={() => setShowOrders(!showOrders)}
        >
          {showOrders ? t.profile.hideOrderHistory : t.profile.showOrderHistory}
        </button>
      </div>

      <div id="order-list" hidden={!showOrders}>
        {failed ? (
          <p className="form-status is-error" role="alert">
            {t.profile.loadFailed}
          </p>
        ) : !orders || orders.length === 0 ? (
          <p className="muted">{orders ? t.profile.noOrders : t.auth.loading}</p>
        ) : (
          <ul className="order-list">
            {orders.map((order) => (
              <li key={order.uuid} className="order-entry">
                <div className="order-meta">
                  <span>
                    <span className="muted">{t.profile.date}</span> {dateFormat.format(new Date(order.createdAt))}
                  </span>
                  <OrderNumber id={order.id} label={t.profile.orderId} />
                </div>
                <ul className="order-items">
                  {order.items.map((item) => (
                    <li key={item.productId}>
                      <span>{item.name}</span>
                      <span className="muted">&times; {item.quantity}</span>
                    </li>
                  ))}
                </ul>
                <div className="order-foot">
                  <span>
                    <span className="muted">{t.profile.payment}</span> {paymentText(order.payment)}
                  </span>
                  <strong>{t.price(order.total)}</strong>
                </div>
                <div className="order-state">
                  <span>
                    <span className="muted">{t.profile.status}</span> {stateText(order, t)}
                  </span>
                  <div className="order-actions">
                    {isPayable(order) && (
                      <button type="button" className="btn btn-primary" disabled={paying !== ""} onClick={() => pay(order)}>
                        {paying === order.uuid ? t.checkout.openingPayment : t.profile.payNow}
                      </button>
                    )}
                    {order.payment.method === "stripe" && !order.expired && CANCELLABLE.includes(order.state) && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-danger-quiet"
                        disabled={paying === order.uuid}
                        onClick={() => {
                          setCancelError("");
                          setCancelling(order);
                        }}
                      >
                        {t.profile.cancelOrder}
                      </button>
                    )}
                  </div>
                </div>
                {payNote.uuid === order.uuid && isPayable(order) && (
                  <p className={`form-status ${payNote.error ? "is-error" : ""}`} role={payNote.error ? "alert" : "status"}>
                    {payNote.text}
                  </p>
                )}
                {order.expired && <p className="form-note">{t.profile.expiredNote}</p>}
                {order.state === "refund_failed" && <p className="form-note">{t.profile.refundFailedNote}</p>}
                <OrderSteps order={order} lang={lang} />
                {cancelled === order.uuid && (
                  <p className="form-status" role="status" tabIndex={-1} ref={said}>
                    {order.state === "refunded" ? t.profile.cancelledRefunded : t.profile.cancelled}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Only for a person with an order from Stripe. It stays in the page while closed, so the focus returns. */}
      {orders?.some((order) => order.payment.method === "stripe") && (
        <ConfirmDialog
          open={cancelling !== null}
          title={cancelling ? t.profile.cancelTitle(orderNumber(cancelling.id)) : ""}
          text={inDialog && PAID.includes(inDialog.state) ? t.profile.cancelPaidText : t.profile.cancelUnpaidText}
          error={cancelError}
          confirmLabel={busy ? t.profile.cancelling : t.profile.cancelConfirm}
          cancelLabel={t.profile.cancelKeep}
          busy={busy}
          onConfirm={() => cancelling && cancel(cancelling)}
          onCancel={() => setCancelling(null)}
        />
      )}
    </section>
  );
};

export default OrderHistory;
