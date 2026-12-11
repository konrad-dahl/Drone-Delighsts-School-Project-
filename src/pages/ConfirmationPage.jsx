// File: src/pages/ConfirmationPage.jsx

import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import { getOrderByUUID } from "../api/orderService";

const ConfirmationPage = ({ lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const navigate = useNavigate();
  const { state } = useLocation();
  const uuid = state?.uuid;

  const [order, setOrder] = useState(null);

  useEffect(() => {
    if (!uuid) {
      navigate(routes[lang].home);
      return;
    }
    getOrderByUUID(uuid).then((data) => {
      if (!data) {
        navigate(routes[lang].home);
        return;
      }

      setOrder(data);
    });
  }, [uuid, navigate, lang]);

  if (!order) return null;

  const {
    fullName,
    streetAddress,
    apartment,
    city,
    postalCode,
    phone,
    deliveryNote,
    items,
    totalPrice,
    paymentMethod,
    paymentDetails,
    uuid: orderUUID,
  } = order;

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
            <span className="muted">{t.confirmation.orderIdLabel}</span>{" "}
            <strong>{orderUUID}</strong>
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
              <li key={item.id}>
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
            <strong>{t.price(totalPrice)}</strong>
          </p>
        </section>

        <section className="confirmation-block">
          <h2>{t.confirmation.paymentMethodTitle}</h2>
          {paymentMethod === "card" ? (
            <p>
              {t.confirmation.cardEndingLabel(paymentDetails.cardNumber.slice(-4))}
            </p>
          ) : (
            <p>
              <span className="muted">{t.confirmation.swishPhoneLabel}</span>{" "}
              {paymentDetails.swishPhone}
            </p>
          )}
        </section>
      </div>
    </div>
  );
};

export default ConfirmationPage;
