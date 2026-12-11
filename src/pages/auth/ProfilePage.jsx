// File: src/pages/auth/ProfilePage.jsx

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { dictionary } from "../../i18n/dictionary";
import { routes } from "../../site/routes";
import Field from "../../components/Field";
import {
  loadUserSession,
  getUserById,
  updateUserById,
  clearUserSession,
} from "../../api/userService";
import { getAllOrders } from "../../api/orderService";
import {
  validateFullName,
  validateStreetAddress,
  validateCity,
  validatePostalCode,
  validatePhoneNumber,
  validatePassword,
  validatePasswordMatch,
} from "../../utils/validationService";

const ProfilePage = ({ lang }) => {
  const t = dictionary[lang];
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [orders, setOrders] = useState([]);
  const [showOrders, setShowOrders] = useState(false);

  const [formData, setFormData] = useState({
    fullName: "",
    streetAddress: "",
    apartment: "",
    city: "",
    postalCode: "",
    phone: "",
  });

  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmNewPassword: "",
  });

  const [errors, setErrors] = useState({});
  const [passwordErrors, setPasswordErrors] = useState({});
  const [detailsStatus, setDetailsStatus] = useState(null);
  const [passwordStatus, setPasswordStatus] = useState("");

  useEffect(() => {
    const session = loadUserSession();
    if (!session?.id) {
      navigate(routes[lang].login, { state: { from: "profile" } });
      return;
    }

    getUserById(session.id).then((data) => {
      if (!data) {
        navigate(routes[lang].login, { state: { from: "profile" } });
        return;
      }

      setUser(data);
      setFormData({
        fullName: data.fullName || "",
        streetAddress: data.streetAddress || "",
        apartment: data.apartment || "",
        city: data.city || "",
        postalCode: data.postalCode || "",
        phone: data.phone || "",
      });
    });

    getAllOrders().then((data) => {
      const userOrders = data.filter((order) => order.userId === session.id);
      setOrders(userOrders);
    });
  }, [navigate, lang]);

  const handleLogout = () => {
    clearUserSession();
    navigate(routes[lang].login);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setDetailsStatus(null);
  };

  const handlePasswordChange = (e) => {
    const { name, value } = e.target;
    setPasswordData((prev) => ({ ...prev, [name]: value }));
    setPasswordStatus("");
  };

  const validateProfileForm = () => {
    const newErrors = {
      fullName: validateFullName(formData.fullName, t.validation),
      streetAddress: validateStreetAddress(formData.streetAddress, t.validation),
      city: validateCity(formData.city, t.validation),
      postalCode: validatePostalCode(formData.postalCode, t.validation),
      phone: validatePhoneNumber(formData.phone, t.validation),
    };

    Object.keys(newErrors).forEach((key) => {
      if (!newErrors[key]) delete newErrors[key];
    });

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const validatePasswordForm = () => {
    const newErrors = {
      currentPassword: validatePassword(passwordData.currentPassword, t.validation),
      newPassword: validatePassword(passwordData.newPassword, t.validation),
      confirmNewPassword: validatePasswordMatch(
        passwordData.newPassword,
        passwordData.confirmNewPassword,
        t.validation
      ),
    };

    Object.keys(newErrors).forEach((key) => {
      if (!newErrors[key]) delete newErrors[key];
    });

    setPasswordErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSaveProfile = () => {
    if (!validateProfileForm()) return;

    updateUserById(user.id, formData).then((res) => {
      if (res) {
        setUser(res);
        setDetailsStatus({ ok: true, text: t.profile.profileUpdated });
        setErrors({});
      } else {
        setDetailsStatus({ ok: false, text: t.profile.updateFailed });
      }
    });
  };

  const handleSavePassword = () => {
    if (!validatePasswordForm()) return;

    setPasswordStatus(t.profile.passwordChangePlaceholder);
    setPasswordErrors({});
  };

  const dateFormat = new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", {
    dateStyle: "medium",
  });

  return (
    <div className="page account">
      <h1 className="page-title">{t.profile.title}</h1>
      <p className="account-user">
        {t.profile.loggedInAs} <strong>{user?.fullName}</strong>
        <button type="button" className="btn-link" onClick={handleLogout}>
          {t.profile.logout}
        </button>
      </p>

      <div className="profile-grid">
        <form
          className="profile-block"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveProfile();
          }}
        >
          <h2>{t.profile.changeDetailsTitle}</h2>
          <Field
            name="fullName"
            label={t.profile.fullName}
            autoComplete="name"
            value={formData.fullName}
            onChange={handleChange}
            error={errors.fullName}
          />
          <Field
            name="streetAddress"
            label={t.profile.streetAddress}
            autoComplete="address-line1"
            value={formData.streetAddress}
            onChange={handleChange}
            error={errors.streetAddress}
          />
          <Field
            name="apartment"
            label={t.profile.apartment}
            autoComplete="address-line2"
            value={formData.apartment}
            onChange={handleChange}
          />
          <div className="field-row">
            <Field
              name="city"
              label={t.profile.city}
              autoComplete="address-level2"
              value={formData.city}
              onChange={handleChange}
              error={errors.city}
            />
            <Field
              name="postalCode"
              label={t.profile.postalCode}
              autoComplete="postal-code"
              value={formData.postalCode}
              onChange={handleChange}
              error={errors.postalCode}
            />
          </div>
          <Field
            name="phone"
            label={t.profile.phoneNumber}
            type="tel"
            autoComplete="tel"
            value={formData.phone}
            onChange={handleChange}
            error={errors.phone}
          />
          <p
            className={`form-status${detailsStatus && !detailsStatus.ok ? " is-error" : ""}`}
            role="status"
          >
            {detailsStatus?.text}
          </p>
          <button className="btn btn-primary" type="submit">
            {t.profile.saveChanges}
          </button>
        </form>

        <form
          className="profile-block"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            handleSavePassword();
          }}
        >
          <h2>{t.profile.changePasswordTitle}</h2>
          <Field
            name="currentPassword"
            label={t.profile.currentPassword}
            type="password"
            autoComplete="current-password"
            value={passwordData.currentPassword}
            onChange={handlePasswordChange}
            error={passwordErrors.currentPassword}
          />
          <Field
            name="newPassword"
            label={t.profile.newPassword}
            type="password"
            autoComplete="new-password"
            value={passwordData.newPassword}
            onChange={handlePasswordChange}
            error={passwordErrors.newPassword}
          />
          <Field
            name="confirmNewPassword"
            label={t.profile.confirmNewPassword}
            type="password"
            autoComplete="new-password"
            value={passwordData.confirmNewPassword}
            onChange={handlePasswordChange}
            error={passwordErrors.confirmNewPassword}
          />
          <p className="form-status" role="status">
            {passwordStatus}
          </p>
          <button className="btn btn-primary" type="submit">
            {t.profile.savePassword}
          </button>
        </form>
      </div>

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
            {showOrders
              ? t.profile.hideOrderHistory
              : t.profile.showOrderHistory}
          </button>
        </div>

        <div id="order-list" hidden={!showOrders}>
          {orders.length === 0 ? (
            <p className="muted">{t.profile.noOrders}</p>
          ) : (
            <ul className="order-list">
              {[...orders]
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                .map((order) => (
                  <li key={order.uuid} className="order-entry">
                    <div className="order-meta">
                      <span>
                        <span className="muted">{t.profile.date}</span>{" "}
                        {dateFormat.format(new Date(order.createdAt))}
                      </span>
                      <span className="order-uuid">
                        <span className="muted">{t.profile.orderId}</span> {order.uuid}
                      </span>
                    </div>
                    <ul className="order-items">
                      {order.items?.map((item, idx) => (
                        <li key={idx}>
                          <span>{item.name}</span>
                          <span className="muted">&times; {item.quantity}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="order-foot">
                      <span>
                        <span className="muted">{t.profile.payment}</span>{" "}
                        {order.paymentMethod}
                      </span>
                      <strong>{t.price(order.totalPrice)}</strong>
                    </div>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};

export default ProfilePage;
