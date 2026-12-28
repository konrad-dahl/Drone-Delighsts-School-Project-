// The delivery details form of the profile page: loads from the signed-in person's profile, saves through the API.

import { useState } from "react";
import { useAppAuth } from "@konrad-dahl/clerk-kit/react";
import Field from "../../components/Field";
import { dictionary } from "../../i18n/dictionary";
import { saveProfile } from "../../api/accountService";
import { deliveryErrors, deliveryOf } from "../../utils/profile";
import { LIMITS } from "../../../server/rules.js";

/**
 * @param {object} props
 * @param {import("../../i18n/dictionary").Lang} props.lang
 * @param {import("../../../server/data.js").PublicUser} props.user
 */
const DeliveryForm = ({ lang, user }) => {
  const t = dictionary[lang];
  const { authFetch, refresh } = useAppAuth();
  const [formData, setFormData] = useState(() => deliveryOf(user));
  const [errors, setErrors] = useState(/** @type {Record<string, string | null>} */ ({}));
  const [status, setStatus] = useState(/** @type {{ ok: boolean, text: string } | null} */ (null));
  const [saving, setSaving] = useState(false);

  const handleChange = (/** @type {import("react").ChangeEvent<HTMLInputElement | HTMLTextAreaElement>} */ e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setStatus(null);
  };

  const handleSubmit = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    const found = deliveryErrors(formData, t.validation);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      const saved = await saveProfile(authFetch, formData);
      setFormData(deliveryOf(saved));
      await refresh();
      setStatus({ ok: true, text: t.profile.profileUpdated });
    } catch {
      setStatus({ ok: false, text: t.profile.updateFailed });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="profile-block" noValidate onSubmit={handleSubmit}>
      <h2>{t.profile.changeDetailsTitle}</h2>
      <Field
        name="fullName"
        label={t.profile.fullName}
        autoComplete="name"
        maxLength={LIMITS.fullName}
        value={formData.fullName}
        onChange={handleChange}
        error={errors.fullName}
      />
      <Field
        name="streetAddress"
        label={t.profile.streetAddress}
        autoComplete="address-line1"
        maxLength={LIMITS.streetAddress}
        value={formData.streetAddress}
        onChange={handleChange}
        error={errors.streetAddress}
      />
      <Field
        name="apartment"
        label={t.profile.apartment}
        autoComplete="address-line2"
        maxLength={LIMITS.apartment}
        value={formData.apartment}
        onChange={handleChange}
        error={errors.apartment}
      />
      <div className="field-row">
        <Field
          name="city"
          label={t.profile.city}
          autoComplete="address-level2"
          maxLength={LIMITS.city}
          value={formData.city}
          onChange={handleChange}
          error={errors.city}
        />
        <Field
          name="postalCode"
          label={t.profile.postalCode}
          autoComplete="postal-code"
          maxLength={LIMITS.postalCode}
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
        maxLength={LIMITS.phone}
        value={formData.phone}
        onChange={handleChange}
        error={errors.phone}
      />
      <p className={`form-status${status && !status.ok ? " is-error" : ""}`} role="status">
        {status?.text}
      </p>
      <button className="btn btn-primary" type="submit" disabled={saving}>
        {saving ? t.profile.saving : t.profile.saveChanges}
      </button>
    </form>
  );
};

export default DeliveryForm;
