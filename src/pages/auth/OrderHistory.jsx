// The person's own orders, newest first, folded away until asked for.

import { useEffect, useState } from "react";
import OrderNumber from "../../components/OrderNumber";
import { useAppAuth } from "@konrad-dahl/clerk-kit/react";
import { dictionary } from "../../i18n/dictionary";
import { getOrders } from "../../api/orderService";

const OrderHistory = (/** @type {{ lang: import("../../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const { authFetch } = useAppAuth();
  const [orders, setOrders] = useState(/** @type {import("../../../server/data.js").Order[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [showOrders, setShowOrders] = useState(false);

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

  const paymentText = (/** @type {import("../../../server/data.js").Order["payment"]} */ payment) =>
    payment.method === "card" ? t.confirmation.cardEndingLabel(payment.cardLast4) : `${t.checkout.swish} ${payment.swishPhone}`;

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
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

export default OrderHistory;
