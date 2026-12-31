// File: src/pages/CheckoutPage.jsx
// Open to everybody; only the order itself needs a signed-in person. A visitor sees the order, its total and how it is
// paid, and is asked to sign in by the last button, which brings them back here with the cart and what they had typed.
// The delivery details start from the profile; a person whose profile is not complete fills them in here and they are
// saved to the account with the first order. The order goes to the API as dish ids and quantities, and a card is
// described by its last four digits only. When the API does not answer, the page says that ordering is down. With payment
// on Stripe's page nothing about a card or Swish is asked here: the order is placed, the browser goes to Stripe, and the
// cart is kept until the order is paid.

import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { dictionary } from "../i18n/dictionary";
import { routes } from "../site/routes";
import {
  getCart,
  clearCart,
  forgetPayment,
  orderKey,
  rememberOrder,
  repriceCart,
  syncCart,
} from "../utils/cartService";
import { dishName } from "../utils/dishText";
import Field from "../components/Field";
import { useAppAuth } from "../auth/appAuth";
import { SignInWaiting } from "../auth/SignInUnavailable";
import { useSignInStalled } from "../auth/useSignInStalled";
import { keepPlacedOrder } from "../utils/placedOrder";
import { ApiError, isNoAnswer } from "../api/base";
import { apiAnswers, placeOrder } from "../api/orderService";
import { saveProfile } from "../api/accountService";
import { getProducts } from "../api/productService";
import { deliveryErrors, deliveryOf, isProfileComplete, orderPayload } from "../utils/profile";
import { validateCardLast4, validateDeliveryNote, validateSwishPhone } from "../utils/validationService";
import { followPhone } from "../utils/checkoutPhone";
import { forgetDraft, keepDraft, readDraft, startingForm } from "../utils/checkoutDraft";
import { LIMITS } from "../../server/rules.js";

const CheckoutPage = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const r = routes[lang];
  const navigate = useNavigate();
  const t = dictionary[lang];
  const [api, setApi] = useState(/** @type {"checking" | "down" | "simulated" | "stripe"} */ ("checking"));
  // Asked once, as the page opens: an order empties the cart too, and then goes to its confirmation.
  const [openedEmpty] = useState(() => getCart().length === 0);
  /** @type {import("@konrad-dahl/clerk-kit/react").AppAuth<import("../../server/data.js").PublicUser>} */
  const { status, user, authFetch, refresh, signOut } = useAppAuth();
  const stalled = useSignInStalled();
  const [cartItems, setCartItems] = useState(getCart);
  // How many dishes were taken out of the cart because the menu no longer has them.
  const [removed, setRemoved] = useState(0);
  const [repriced, setRepriced] = useState(false);

  useEffect(() => {
    if (openedEmpty) navigate(r.cart, { replace: true });
  }, [openedEmpty, navigate, r.cart]);

  /** Takes the menu's word for what the cart holds; how many dishes went. */
  const takeMenu = (/** @type {import("../../server/seed.js").Product[]} */ menu) => {
    const { removed: gone, repriced: changed } = syncCart(menu);
    if (gone > 0) setRemoved(gone);
    if (changed > 0) setRepriced(true);
    setCartItems(getCart());
    return gone;
  };

  useEffect(() => {
    // Without an answer the cart stays as it was stored: the order is still checked by the server.
    getProducts().then(takeMenu, () => {});
  }, []);

  useEffect(() => {
    let current = true;
    apiAnswers().then((answers) => {
      if (current) setApi(!answers ? "down" : answers.stripe ? "stripe" : "simulated");
    });
    return () => {
      current = false;
    };
  }, []);

  if (openedEmpty) return null;
  if (api === "down") return <OrderingDown lang={lang} />;
  if (api === "checking" || status === "loading") {
    return <SignInWaiting lang={lang} title={t.checkout.title} stalled={stalled} />;
  }

  return (
    <CheckoutForm
      // The e-mail, not the id: a new person has no id until this form saves their details. A visitor has neither.
      key={user?.email ?? ""}
      lang={lang}
      stripe={api === "stripe"}
      user={user}
      cartItems={cartItems}
      removed={removed}
      repriced={repriced}
      onMenuChanged={async () => takeMenu(await getProducts({ cache: "no-cache" }))}
      onReprice={async () => {
        repriceCart(await getProducts({ cache: "no-cache" }));
        setCartItems(getCart());
      }}
      authFetch={authFetch}
      refresh={refresh}
      onSignOut={async () => {
        navigate(r.home);
        await signOut();
      }}
    />
  );
};

/** True when the API refused an order because it names a dish that is not on the menu. */
const isOffMenu = (/** @type {ApiError} */ error) =>
  error.status === 400 && Object.keys(error.fields ?? {}).some((field) => /^items\[\d+\]\.productId$/.test(field));

/** The checkout when the API does not answer: no form to fill in for an order that cannot be sent. */
const OrderingDown = (/** @type {{ lang: import("../i18n/dictionary").Lang }} */ { lang }) => {
  const t = dictionary[lang];
  return (
    <div className="page checkout">
      <h1 className="page-title">{t.checkout.title}</h1>
      <div className="checkout-down">
        <p role="alert">{t.checkout.orderingDown}</p>
        <div className="checkout-down-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            {t.checkout.tryAgain}
          </button>
          <Link to={routes[lang].cart} className="btn btn-quiet">
            {t.checkout.backToCart}
          </Link>
        </div>
      </div>
    </div>
  );
};

/**
 * @typedef {import("../utils/checkoutDraft").FormData} FormData
 * @typedef {"card" | "swish"} PaymentMethod
 */

/**
 * @param {object} props
 * @param {import("../i18n/dictionary").Lang} props.lang
 * @param {boolean} props.stripe  payment happens on Stripe's page
 * @param {import("../../server/data.js").PublicUser | null} props.user  null for a visitor who has not signed in
 * @param {ReturnType<typeof getCart>} props.cartItems
 * @param {number} props.removed  how many dishes have left the cart because they left the menu
 * @param {boolean} props.repriced  a dish in the cart has taken a new price from the menu
 * @param {() => Promise<number>} props.onMenuChanged  takes out of the cart what the menu of now no longer has
 * @param {() => Promise<void>} props.onReprice  brings the cart to the menu's prices of now
 * @param {import("../api/base").AuthFetch} props.authFetch
 * @param {() => Promise<void>} props.refresh
 * @param {() => Promise<void>} props.onSignOut
 */
const CheckoutForm = ({
  lang,
  stripe,
  user,
  cartItems,
  removed,
  repriced,
  onMenuChanged,
  onReprice,
  authFetch,
  refresh,
  onSignOut,
}) => {
  const t = dictionary[lang];
  const r = routes[lang];
  const navigate = useNavigate();
  const profileComplete = isProfileComplete(user, t.validation);
  // What was typed here before the sign-in.
  const [draft] = useState(readDraft);
  const [formData, setFormData] = useState(() => startingForm(user, draft));
  const [ownSwish, setOwnSwish] = useState(draft?.ownSwish ?? false);
  const [chosen, setPaymentMethod] = useState(/** @type {PaymentMethod} */ (draft?.method ?? "card"));
  const paymentMethod = stripe ? "stripe" : chosen;
  const [errors, setErrors] = useState(/** @type {Record<string, string | null>} */ ({}));
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState("");

  // The form has it now, so the tab need not keep it. A visitor who comes back without signing in still finds it.
  const signedIn = user !== null;
  useEffect(() => {
    if (signedIn) forgetDraft();
  }, [signedIn]);

  // Back from Stripe's page with the browser's back button, the page may be the one that was left, button and all.
  useEffect(() => {
    const back = (/** @type {PageTransitionEvent} */ e) => {
      if (e.persisted) setSubmitting(false);
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  const findErrors = (/** @type {FormData} */ data, /** @type {PaymentMethod | "stripe"} */ method) => {
    const found = deliveryErrors(data, t.validation);
    found.deliveryNote = validateDeliveryNote(data.deliveryNote, t.validation);
    if (method === "card") found.cardLast4 = validateCardLast4(data.cardLast4, t.validation);
    if (method === "swish") found.swishPhone = validateSwishPhone(data.swishPhone, t.validation);
    return Object.fromEntries(Object.entries(found).filter(([, reason]) => reason));
  };

  const handleChange = (/** @type {import("react").ChangeEvent<HTMLInputElement | HTMLTextAreaElement>} */ e) => {
    const { name, value } = e.target;
    const { form: next, ownSwish: own } = followPhone(formData, ownSwish, name, value);
    setFormData(next);
    setOwnSwish(own);
    if (attemptedSubmit) setErrors(findErrors(next, paymentMethod));
  };

  const choosePayment = (/** @type {PaymentMethod} */ method) => {
    setPaymentMethod(method);
    if (attemptedSubmit) setErrors(findErrors(formData, method));
  };

  /** To the login page, which leads back here; what has been typed waits in the tab. */
  const askToSignIn = () => {
    keepDraft({ form: formData, ownSwish, method: chosen });
    navigate(r.login, { state: { from: "checkout" } });
  };

  const handlePurchase = async () => {
    if (submitting) return;
    // The stored cart too: another tab may have placed this order and emptied it.
    if (cartItems.length === 0 || getCart().length === 0) {
      navigate(r.cart);
      return;
    }
    // Nothing is checked before the sign-in: the saved details may fill what is empty here.
    if (!user) {
      askToSignIn();
      return;
    }

    setAttemptedSubmit(true);
    const found = findErrors(formData, paymentMethod);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      // Bring the first field that needs attention into view once the errors are drawn.
      setTimeout(() => /** @type {HTMLElement | null} */ (document.querySelector(".has-error input, .has-error textarea"))?.focus(), 0);
      return;
    }

    setSubmitting(true);
    setFailure("");
    const body = orderPayload({
      cart: cartItems,
      delivery: formData,
      deliveryNote: formData.deliveryNote,
      paymentMethod,
      cardLast4: formData.cardLast4,
      swishPhone: formData.swishPhone,
    });
    // Before anything is awaited, so two presses take the same key.
    const key = orderKey(body);
    let saved = false;
    try {
      if (!profileComplete) {
        await saveProfile(authFetch, deliveryOf(formData));
        saved = true;
      }
      // Neither the language nor the shown total is part of the key: the same cart sent from the other language, or
      // after a price change, is the same order.
      const order = await placeOrder(authFetch, { ...body, expectedTotal: total, lang }, key);
      if (!stripe) clearCart();
      else if (order.checkoutUrl) rememberOrder(order.uuid);
      else forgetPayment();
      // The button stays busy while the browser leaves for Stripe.
      if (order.checkoutUrl) window.location.assign(order.checkoutUrl);
      else {
        // Details saved with this order are read back only now. A read that fails counts as signed out, which before the
        // order was on its confirmation would have sent the customer to the sign-in page. So the confirmation is handed
        // the order to show whatever that read says.
        if (saved) keepPlacedOrder(order);
        navigate(r.confirmation, { state: { uuid: order.uuid } });
        if (saved) void refresh();
      }
    } catch (error) {
      // The details are saved and nothing was ordered: read them back, where the API is answering.
      if (saved && !isNoAnswer(error)) void refresh();
      if (error instanceof ApiError && error.status === 401) askToSignIn();
      else if (error instanceof ApiError && error.code === "payment_unavailable") setFailure(t.checkout.paymentUnavailable);
      else if (error instanceof ApiError && error.code === "too_many_orders") setFailure(t.checkout.tooManyOrders);
      else if (error instanceof ApiError && error.code === "too_many_requests") setFailure(t.checkout.tooManyRequests);
      else if (error instanceof ApiError && error.code === "price_changed") {
        // The new total is on the page before the message says to look at it. Pressing again orders at that total.
        const read = await onReprice().then(
          () => true,
          () => false,
        );
        setFailure(read ? t.checkout.priceChanged : t.checkout.orderFailed);
      }
      else if (error instanceof ApiError && isOffMenu(error)) {
        // A dish left the menu while the page was open. The cart loses it, and the page says so.
        const gone = await onMenuChanged().catch(() => 0);
        setFailure(gone > 0 ? t.checkout.nothingOrdered : t.checkout.orderFailed);
      }
      else setFailure(isNoAnswer(error) ? t.checkout.orderingDown : t.checkout.orderFailed);
      setSubmitting(false);
    }
  };

  const total = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const dishes = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const [payLabel, busyLabel] = stripe
    ? [t.checkout.toPayment, t.checkout.openingPayment]
    : [t.checkout.placeOrder, t.checkout.placing];

  return (
    <div className="page checkout">
      <h1 className="page-title">{t.checkout.title}</h1>
      {/* On a phone the summary comes after the form, so the total is said here too. */}
      <p className="page-lede">
        {t.menu.count(dishes)}, {t.price(total)}. {stripe && t.checkout.stripeLede}
      </p>

      <div className="checkout-layout">
        <form
          id="checkout-form"
          className="checkout-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            handlePurchase();
          }}
        >
          {user && (
            <fieldset className="checkout-block">
              <h2>{t.checkout.accountTitle}</h2>
              <p className="checkout-user">
                {t.checkout.loggedInAs} <strong>{user.fullName || user.name || user.email}</strong>
                <button type="button" className="btn-link" onClick={onSignOut}>
                  {t.checkout.logout}
                </button>
              </p>
            </fieldset>
          )}

          <fieldset className="checkout-block">
            <h2>{t.checkout.deliveryAddressTitle}</h2>
            {!user && <p className="form-note">{t.checkout.savedDetails}</p>}
            <Field
              name="fullName"
              label={t.checkout.fullName}
              autoComplete="name"
              maxLength={LIMITS.fullName}
              value={formData.fullName}
              onChange={handleChange}
              error={errors.fullName}
            />
            <Field
              name="streetAddress"
              label={t.checkout.streetAddress}
              autoComplete="address-line1"
              maxLength={LIMITS.streetAddress}
              value={formData.streetAddress}
              onChange={handleChange}
              error={errors.streetAddress}
            />
            <Field
              name="apartment"
              label={t.checkout.apartmentLabel}
              autoComplete="address-line2"
              maxLength={LIMITS.apartment}
              value={formData.apartment}
              onChange={handleChange}
              error={errors.apartment}
            />
            <div className="field-row">
              <Field
                name="city"
                label={t.checkout.city}
                autoComplete="address-level2"
                maxLength={LIMITS.city}
                value={formData.city}
                onChange={handleChange}
                error={errors.city}
              />
              <Field
                name="postalCode"
                label={t.checkout.postalCode}
                autoComplete="postal-code"
                maxLength={LIMITS.postalCode}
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
              maxLength={LIMITS.phone}
              value={formData.phone}
              onChange={handleChange}
              error={errors.phone}
            />
            {!profileComplete && (
              <p className="form-note">
                {t.checkout.detailsSaved}
                {/* A new tab, so what is typed into the form stays. */}
                <Link to={r.privacy} target="_blank" className="form-note-link">
                  {t.footer.privacy}
                </Link>
              </p>
            )}
          </fieldset>

          <fieldset className="checkout-block">
            <h2>{t.checkout.deliveryInstructions}</h2>
            <Field
              name="deliveryNote"
              label={t.checkout.notes}
              multiline
              maxLength={LIMITS.deliveryNote}
              value={formData.deliveryNote}
              onChange={handleChange}
              error={errors.deliveryNote}
            />
          </fieldset>

          <fieldset className="checkout-block">
            <h2>{t.checkout.paymentMethodTitle}</h2>
            {stripe ? (
              <>
                <p>{t.checkout.stripeNote}</p>
                <p className="form-note demo-note">{t.checkout.stripeDemoNote}</p>
              </>
            ) : (
              <>
                <p className="form-note demo-note">{t.checkout.demoNote}</p>
                <div className="choice" role="radiogroup" aria-label={t.checkout.choosePayment}>
                  <label>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="card"
                      checked={paymentMethod === "card"}
                      onChange={() => choosePayment("card")}
                    />
                    {t.checkout.card}
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="swish"
                      checked={paymentMethod === "swish"}
                      onChange={() => choosePayment("swish")}
                    />
                    {t.checkout.swish}
                  </label>
                </div>

                {paymentMethod === "card" && (
                  <>
                    <Field
                      name="cardLast4"
                      label={t.checkout.cardLast4}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      pattern="\d{4}"
                      maxLength={4}
                      value={formData.cardLast4}
                      onChange={handleChange}
                      error={errors.cardLast4}
                    />
                    <p className="form-note">{t.checkout.cardLast4Hint}</p>
                  </>
                )}

                {paymentMethod === "swish" && (
                  <Field
                    name="swishPhone"
                    label={t.checkout.swishPhone}
                    type="tel"
                    maxLength={LIMITS.phone}
                    value={formData.swishPhone}
                    onChange={handleChange}
                    error={errors.swishPhone}
                  />
                )}
              </>
            )}
          </fieldset>
        </form>

        <aside className="summary" aria-label={t.checkout.orderSummaryTitle}>
          <h2>{t.checkout.orderSummaryTitle}</h2>
          <ul className="summary-lines">
            {cartItems.map((item) => (
              <li key={item.id}>
                <span>
                  {dishName(item, lang)} <span className="muted">&times; {item.quantity}</span>
                </span>
                <span className="price">{t.price(item.price * item.quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="summary-line">
            <span>{t.checkout.total}</span>
            <strong className="summary-total">{t.price(total)}</strong>
          </div>
          {repriced && (
            <p className="form-note" role="status">
              {t.cart.repriced}
            </p>
          )}
          {removed > 0 && (
            <p className="form-note" role="status">
              {t.cart.offMenu(removed)}
            </p>
          )}
          <p className="form-status is-error" role="alert">
            {failure}
          </p>
          {/* The form's own button, so Enter in a field does what a press here does. */}
          <button
            type="submit"
            form="checkout-form"
            className="btn btn-primary btn-large btn-block"
            disabled={submitting}
          >
            {!user ? t.checkout.signIn : submitting ? busyLabel : payLabel}
          </button>
          {!user && <p className="form-note">{t.checkout.signInNote}</p>}
        </aside>
      </div>
    </div>
  );
};

export default CheckoutPage;
