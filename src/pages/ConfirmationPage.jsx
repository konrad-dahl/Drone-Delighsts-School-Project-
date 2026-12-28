// File: src/pages/ConfirmationPage.jsx

import { useEffect, useState } from "react";
import OrderNumber from "../components/OrderNumber";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import { getOrder } from "../api/orderService";
import { useRequireAuth } from "../auth/useRequireAuth";

const ConfirmationPage = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const navigate = useNavigate();
  const { state } = useLocation();
  const uuid = state?.uuid;
  const { status, authFetch } = useRequireAuth(lang, "profile");

  const [order, setOrder] = useState(/** @type {import("../../server/data.js").Order | null} */ (null));

  useEffect(() => {
    if (status === "loading" || status === "signedOut") return;
    if (!uuid) {
      navigate(routes[lang].home);
      return;
    }
    getOrder(authFetch, uuid)
      .then((data) => {
        if (!data) navigate(routes[lang].home);
        else setOrder(data);
      })
      .catch(() => navigate(routes[lang].home));
  }, [status, authFetch, uuid, navigate, lang]);

  if (!order) return null;

  const { delivery, deliveryNote, items, total, payment, id: orderId } = order;
  const { fullName, streetAddress, apartment, city, postalCode, phone } = delivery;

  return (
    <div className="page confirmation">
      <div className="confirmation-top">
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
        <div>
          <h1 className="page-title">{t.confirmation.thankYouTitle}</h1>
          <p className="page-lede">{t.confirmation.successMessage}</p>
          <p className="order-id">
            <OrderNumber id={orderId} label={t.confirmation.orderIdLabel} size="lg" />
          </p>
          <div className="confirmation-actions">
            <Link className="btn btn-primary btn-large" to={r.home}>
              {t.confirmation.goHome}
            </Link>
            <Link className="btn btn-quiet btn-large" to={r.profile}>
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
          ) : (
            <p>
              <span className="muted">{t.confirmation.swishPhoneLabel}</span> {payment.swishPhone}
            </p>
          )}
          <p className="form-note demo-note">{t.confirmation.demoNote}</p>
        </section>
      </div>
    </div>
  );
};

export default ConfirmationPage;
