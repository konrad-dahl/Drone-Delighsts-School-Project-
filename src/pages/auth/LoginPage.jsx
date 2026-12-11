// File: src/pages/auth/LoginPage.jsx

import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { dictionary } from "../../i18n/dictionary";
import { routes } from "../../site/routes";
import Field from "../../components/Field";
import {
  registerUser,
  findUserByCredentials,
  cacheUserSession,
  findUserByPhone,
} from "../../api/userService";
import {
  validatePhoneNumber,
  validatePassword,
  validatePasswordMatch,
  validateFullName,
} from "../../utils/validationService";

const emptyForm = {
  phone: "",
  password: "",
  confirmPassword: "",
  fullName: "",
  streetAddress: "",
  apartment: "",
  city: "",
  postalCode: "",
};

const LoginPage = ({ lang }) => {
  const t = dictionary[lang];
  const navigate = useNavigate();
  const location = useLocation();
  // The page that sent the visitor here is carried as a route key, so it holds in either language.
  const redirectTo =
    location.state?.from === "checkout" ? routes[lang].checkout : routes[lang].profile;
  const [mode, setMode] = useState("login");
  const [formData, setFormData] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [feedback, setFeedback] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const toggleMode = () => {
    setMode(mode === "login" ? "register" : "login");
    setErrors({});
    setFeedback("");
    setFormData(emptyForm);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrors({});
    setFeedback("");
  };

  const validate = () => {
    const errs = {};
    errs.phone = validatePhoneNumber(formData.phone, t.validation, {
      allowMockUser: true,
    });
    errs.password = validatePassword(formData.password, t.validation, 4);

    if (mode === "register") {
      errs.confirmPassword = validatePasswordMatch(
        formData.password,
        formData.confirmPassword,
        t.validation
      );
      errs.fullName = validateFullName(formData.fullName, t.validation);
    }

    Object.keys(errs).forEach((key) => {
      if (errs[key] == null) delete errs[key];
    });
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);

    try {
      if (mode === "login") {
        const user = await findUserByCredentials(
          formData.phone,
          formData.password
        );
        if (!user) {
          setFeedback(t.auth.invalidCredentials);
        } else {
          cacheUserSession(user);
          navigate(redirectTo);
        }
      } else {
        // Check if phone number already exists
        const existingUser = await findUserByPhone(formData.phone);
        if (existingUser) {
          setFeedback(t.auth.phoneAlreadyExists);
          return;
        }
        const newUser = await registerUser(formData);
        cacheUserSession(newUser);
        navigate(redirectTo);
      }
    } catch (err) {
      setFeedback(t.auth.genericError + " " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const isLogin = mode === "login";

  return (
    <div className="page account">
      <div className="account-layout">
        <div className="account-intro">
          <h1 className="page-title">
            {isLogin ? t.auth.loginTitle : t.auth.registerTitle}
          </h1>
          <p className="page-lede">
            {isLogin ? t.auth.loginLede : t.auth.registerLede}
          </p>
          <p className="account-switch">
            <span className="muted">
              {isLogin ? t.auth.noAccount : t.auth.alreadyRegistered}
            </span>{" "}
            <button type="button" className="btn-link" onClick={toggleMode}>
              {isLogin ? t.auth.createOne : t.auth.loginHere}
            </button>
          </p>
        </div>

        <form className="account-form" onSubmit={handleSubmit} noValidate>
          <Field
            name="phone"
            label={`${t.auth.phoneLabel} *`}
            type="tel"
            autoComplete="tel"
            value={formData.phone}
            onChange={handleChange}
            error={errors.phone}
          />
          <Field
            name="password"
            label={`${t.auth.passwordLabel} *`}
            type="password"
            autoComplete={isLogin ? "current-password" : "new-password"}
            value={formData.password}
            onChange={handleChange}
            error={errors.password}
          />

          {!isLogin && (
            <>
              <Field
                name="confirmPassword"
                label={`${t.auth.confirmPasswordLabel} *`}
                type="password"
                autoComplete="new-password"
                value={formData.confirmPassword}
                onChange={handleChange}
                error={errors.confirmPassword}
              />
              <Field
                name="fullName"
                label={`${t.auth.fullNameLabel} *`}
                autoComplete="name"
                value={formData.fullName}
                onChange={handleChange}
                error={errors.fullName}
              />
              <Field
                name="streetAddress"
                label={t.auth.streetAddressLabel}
                autoComplete="address-line1"
                value={formData.streetAddress}
                onChange={handleChange}
              />
              <Field
                name="apartment"
                label={t.auth.apartmentLabel}
                autoComplete="address-line2"
                value={formData.apartment}
                onChange={handleChange}
              />
              <div className="field-row">
                <Field
                  name="city"
                  label={t.auth.cityLabel}
                  autoComplete="address-level2"
                  value={formData.city}
                  onChange={handleChange}
                />
                <Field
                  name="postalCode"
                  label={t.auth.postalCodeLabel}
                  autoComplete="postal-code"
                  value={formData.postalCode}
                  onChange={handleChange}
                />
              </div>
            </>
          )}

          <p className="form-status is-error" role="alert">
            {feedback}
          </p>

          <button
            type="submit"
            className="btn btn-primary btn-large"
            disabled={submitting}
          >
            {submitting
              ? isLogin
                ? t.auth.loggingIn
                : t.auth.creating
              : isLogin
              ? t.auth.loginButton
              : t.auth.createAccountButton}
          </button>
        </form>
      </div>
    </div>
  );
};

export default LoginPage;
