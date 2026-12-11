// File: src/pages/CheckoutPage.jsx

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import { getCart, clearCart } from "../utils/cartService";
import Field from "../components/Field";
import {
  loadUserSession,
  getUserById,
  clearUserSession,
} from "../api/userService";
import { createOrder } from "../api/orderService";
import {
  validateFullName,
  validateStreetAddress,
  validateCity,
  validatePostalCode,
  validatePhoneNumber,
  validateCardNumber,
  validateExpiryDate,
  validateCVV,
  validateSwishPhone,
} from "../utils/validationService";

const CheckoutPage = ({ lang }) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [cartItems, setCartItems] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState("card");
  const [formData, setFormData] = useState({
    fullName: "",
    streetAddress: "",
    apartment: "",
    city: "",
    postalCode: "",
    phone: "",
    deliveryNote: "",
    cardNumber: "",
    expiryDate: "",
    cvv: "",
    swishPhone: "",
  });
  const [errors, setErrors] = useState({});
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  useEffect(() => {
    const session = loadUserSession();
    if (session?.id === null || session?.id === undefined) {
      navigate(routes[lang].login, { state: { from: "checkout" } });
      return;
    }

    getUserById(session.id).then((data) => {
      if (!data) {
        navigate(routes[lang].login, { state: { from: "checkout" } });
        return;
      }

      setUser(data);
      setCartItems(getCart());

      setFormData((prev) => ({
        ...prev,
        fullName: data.fullName || "",
        streetAddress: data.streetAddress || "",
        apartment: data.apartment || "",
        city: data.city || "",
        postalCode: data.postalCode || "",
        phone: data.phone || "",
      }));
    });
  }, [navigate, lang]);

  const handleLogout = () => {
    clearUserSession();
    navigate(r.login);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (attemptedSubmit) validate();
  };

  const validate = () => {
    const newErrors = {};

    newErrors.fullName = validateFullName(formData.fullName, t.validation);
    newErrors.streetAddress = validateStreetAddress(formData.streetAddress, t.validation);
    newErrors.city = validateCity(formData.city, t.validation);
    newErrors.postalCode = validatePostalCode(formData.postalCode, t.validation);
    newErrors.phone = validatePhoneNumber(formData.phone, t.validation);

    if (paymentMethod === "card") {
      newErrors.cardNumber = validateCardNumber(formData.cardNumber, t.validation);
      newErrors.expiryDate = validateExpiryDate(formData.expiryDate, t.validation);
      newErrors.cvv = validateCVV(formData.cvv, t.validation);
    }

    if (paymentMethod === "swish") {
      newErrors.swishPhone = validateSwishPhone(formData.swishPhone, t.validation);
    }

    Object.keys(newErrors).forEach((key) => {
      if (newErrors[key] == null) delete newErrors[key];
    });

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handlePurchase = async () => {
    if (cartItems.length === 0) {
      console.warn("Attempted to submit an empty cart.");
      navigate(r.cart);
      return;
    }

    setAttemptedSubmit(true);
    if (!validate()) {
      // Bring the first field that needs attention into view once the errors are drawn.
      setTimeout(() => {
        document
          .querySelector(".has-error input, .has-error textarea")
          ?.focus();
      }, 0);
      return;
    }

    const order = {
      userId: user.id,
      fullName: formData.fullName,
      streetAddress: formData.streetAddress,
      apartment: formData.apartment,
      city: formData.city,
      postalCode: formData.postalCode,
      phone: formData.phone,
      deliveryNote: formData.deliveryNote,
      items: cartItems,
      totalPrice: cartItems.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
      ),
      createdAt: new Date().toISOString(),
      paymentMethod,
      paymentDetails:
        paymentMethod === "card"
          ? {
              cardNumber: formData.cardNumber,
              expiryDate: formData.expiryDate,
              cvv: formData.cvv,
            }
          : {
              swishPhone: formData.swishPhone,
            },
    };

    const newOrder = await createOrder(order);
    clearCart();
    navigate(r.confirmation, { state: { uuid: newOrder.uuid } });
  };

  const total = cartItems.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  return (
    <div className="page checkout">
      <h1 className="page-title">{t.checkout.title}</h1>

      <div className="checkout-layout">
        <form
          className="checkout-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            handlePurchase();
          }}
        >
          <fieldset className="checkout-block">
            <h2>{t.checkout.accountTitle}</h2>
            <p className="checkout-user">
              {t.checkout.loggedInAs}{" "}
              <strong>{user?.fullName || user?.phone}</strong>
              <button type="button" className="btn-link" onClick={handleLogout}>
                {t.checkout.logout}
              </button>
            </p>
          </fieldset>

          <fieldset className="checkout-block">
            <h2>{t.checkout.deliveryAddressTitle}</h2>
            <Field
              name="fullName"
              label={t.checkout.fullName}
              autoComplete="name"
              value={formData.fullName}
              onChange={handleChange}
              error={errors.fullName}
            />
            <Field
              name="streetAddress"
              label={t.checkout.streetAddress}
              autoComplete="address-line1"
              value={formData.streetAddress}
              onChange={handleChange}
              error={errors.streetAddress}
            />
            <Field
              name="apartment"
              label={t.checkout.apartmentLabel}
              autoComplete="address-line2"
              value={formData.apartment}
              onChange={handleChange}
            />
            <div className="field-row">
              <Field
                name="city"
                label={t.checkout.city}
                autoComplete="address-level2"
                value={formData.city}
                onChange={handleChange}
                error={errors.city}
              />
              <Field
                name="postalCode"
                label={t.checkout.postalCode}
                autoComplete="postal-code"
                value={formData.postalCode}
                onChange={handleChange}
                error={errors.postalCode}
              />
            </div>
            <Field
              name="phone"
              label={t.checkout.phoneNumber}
              type="tel"
              autoComplete="tel"
              value={formData.phone}
              onChange={handleChange}
              error={errors.phone}
            />
          </fieldset>

          <fieldset className="checkout-block">
            <h2>{t.checkout.deliveryInstructions}</h2>
            <Field
              name="deliveryNote"
              label={t.checkout.notes}
              multiline
              value={formData.deliveryNote}
              onChange={handleChange}
            />
          </fieldset>

          <fieldset className="checkout-block">
            <h2>{t.checkout.paymentMethodTitle}</h2>
            <p className="form-note">{t.checkout.demoNote}</p>
            <div className="choice" role="radiogroup" aria-label={t.checkout.choosePayment}>
              <label>
                <input
                  type="radio"
                  name="paymentMethod"
                  value="card"
                  checked={paymentMethod === "card"}
                  onChange={() => setPaymentMethod("card")}
                />
                {t.checkout.card}
              </label>
              <label>
                <input
                  type="radio"
                  name="paymentMethod"
                  value="swish"
                  checked={paymentMethod === "swish"}
                  onChange={() => setPaymentMethod("swish")}
                />
                {t.checkout.swish}
              </label>
            </div>

            {paymentMethod === "card" && (
              <>
                <Field
                  name="cardNumber"
                  label={t.checkout.cardNumber}
                  type="text"
                  inputMode="numeric"
                  autoComplete="cc-number"
                  pattern="\d*"
                  maxLength="16"
                  value={formData.cardNumber}
                  onChange={handleChange}
                  error={errors.cardNumber}
                />
                <div className="field-row">
                  <Field
                    name="expiryDate"
                    label={t.checkout.expiryDate}
                    type="text"
                    autoComplete="cc-exp"
                    placeholder="MM/YY"
                    pattern="\d{2}/\d{2}"
                    maxLength="5"
                    value={formData.expiryDate}
                    onChange={handleChange}
                    error={errors.expiryDate}
                  />
                  <Field
                    name="cvv"
                    label={t.checkout.cvv}
                    type="tel"
                    maxLength="3"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    value={formData.cvv}
                    onChange={handleChange}
                    error={errors.cvv}
                  />
                </div>
              </>
            )}

            {paymentMethod === "swish" && (
              <Field
                name="swishPhone"
                label={t.checkout.swishPhone}
                type="tel"
                value={formData.swishPhone}
                onChange={handleChange}
                error={errors.swishPhone}
              />
            )}
          </fieldset>
        </form>

        <aside className="summary" aria-label={t.checkout.orderSummaryTitle}>
          <h2>{t.checkout.orderSummaryTitle}</h2>
          <ul className="summary-lines">
            {cartItems.map((item) => (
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
          <div className="summary-line">
            <span>{t.checkout.total}</span>
            <strong className="summary-total">{t.price(total)}</strong>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-large btn-block"
            onClick={handlePurchase}
          >
            {t.checkout.placeOrder}
          </button>
        </aside>
      </div>
    </div>
  );
};

export default CheckoutPage;
