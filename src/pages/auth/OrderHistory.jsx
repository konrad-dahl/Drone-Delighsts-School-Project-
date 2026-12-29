// The person's own orders, newest first, folded away until asked for. An order paid through Stripe, or waiting to be,
// shows its state and can be cancelled until the drone takes off; a paid one is refunded.

import { useEffect, useRef, useState } from "react";
import ConfirmDialog from "../../components/ConfirmDialog";
import OrderNumber from "../../components/OrderNumber";
import { useAppAuth } from "../../auth/appAuth";
import { dictionary } from "../../i18n/dictionary";
import { cancelOrder, getOrders } from "../../api/orderService";
import { ApiError } from "../../api/base";
import { orderNumber } from "../../utils/orderNumber";

/** @typedef {import("../../../server/data.js").Order} Order */

/** The states in which an order can still be cancelled. */
const CANCELLABLE = ["awaiting_payment", "payment_failed", "paid", "preparing"];
/** Of those, the ones that have money to send back. */
const PAID = ["paid", "preparing"];

const OrderHistory = (/** @type {{ lang: import("../../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const { authFetch } = useAppAuth();
  const [orders, setOrders] = useState(/** @type {import("../../../server/data.js").Order[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [showOrders, setShowOrders] = useState(false);
  // The order the dialog asks about, what went wrong with cancelling it, and the one that has just been cancelled.
  const [cancelling, setCancelling] = useState(/** @type {Order | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [cancelled, setCancelled] = useState("");
  const said = useRef(/** @type {HTMLParagraphElement | null} */ (null));

  // The button that was pressed is gone, so the focus goes to what says what happened.
  useEffect(() => {
    said.current?.focus();
  }, [cancelled]);

  useEffect(() => {
    let live = true;
    getOrders(authFetch)
      .then((data) => live && setOrders(data))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [authFetch]);

  const dateFormat = new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", { dateStyle: "medium" });

  const paymentText = (/** @type {Order["payment"]} */ payment) => {
    if (payment.method === "card") return t.confirmation.cardEndingLabel(payment.cardLast4);
    if (payment.method === "swish") return `${t.checkout.swish} ${payment.swishPhone}`;
    return t.confirmation.stripeMethod;
  };

  const cancel = async (/** @type {Order} */ order) => {
    setBusy(true);
    setCancelError("");
    try {
      const answer = await cancelOrder(authFetch, order.uuid);
      setOrders((list) => list && list.map((o) => (o.uuid === answer.uuid ? answer : o)));
      setCancelled(answer.uuid);
      setCancelling(null);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === "too_late") {
        setCancelError(t.profile.cancelTooLate);
        getOrders(authFetch).then(setOrders, () => {});
      } else {
        setCancelError(code === "payment_processing" ? t.profile.cancelProcessing : t.profile.cancelFailed);
      }
    } finally {
      setBusy(false);
    }
  };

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
                {order.payment.method === "stripe" && (
                  <div className="order-state">
                    <span>
                      <span className="muted">{t.profile.status}</span> {t.profile.states[order.state]}
                    </span>
                    {CANCELLABLE.includes(order.state) && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-danger-quiet"
                        onClick={() => {
                          setCancelError("");
                          setCancelling(order);
                        }}
                      >
                        {t.profile.cancelOrder}
                      </button>
                    )}
                  </div>
                )}
                {order.state === "refund_failed" && <p className="form-note">{t.profile.refundFailedNote}</p>}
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
          text={cancelling && PAID.includes(cancelling.state) ? t.profile.cancelPaidText : t.profile.cancelUnpaidText}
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
