// File: src/utils/validationService.js

// Every validator takes the validation section of the dictionary for the page's language as `v`:
// `validateCity(value, dictionary[lang].validation)`.

// === Name Validators ===
export const validateFullName = (value, v) => {
  if (!value.trim()) return v.fullNameRequired;
  if (!value.includes(" ")) return v.fullNameFormat;
  return null;
};

// === Address Validators ===
export const validateStreetAddress = (value, v) => {
  if (!value.trim()) return v.streetRequired;
  if (!/\d/.test(value)) return v.streetFormat;
  return null;
};

export const validateCity = (value, v) => {
  if (!value.trim()) return v.cityRequired;
  return null;
};

export const validatePostalCode = (value, v) => {
  if (!/^\d{3}\s?\d{2}$/.test(value)) {
    return v.postalCodeFormat;
  }
  return null;
};

// === Phone Validators ===
export const validatePhoneNumber = (
  value,
  v,
  { allowMockUser = false } = {}
) => {
  const cleaned = value.trim().replace(/\s|-/g, "");

  if (allowMockUser && cleaned === "user") return null;

  const isIntl = /^\+\d{6,15}$/.test(cleaned);
  const isLocal = /^07\d{8}$/.test(cleaned);

  if (!isIntl && !isLocal) {
    return v.phoneFormat;
  }

  return null;
};

// === Password Validators ===
export const validatePassword = (value, v, minLen = 4) => {
  if (!value || value.length < minLen) {
    return v.passwordMinLength(minLen);
  }
  return null;
};

export const validatePasswordMatch = (password, confirmPassword, v) => {
  if (password !== confirmPassword) return v.passwordMismatch;
  return null;
};

// === Payment Validators ===
export const validateCardNumber = (value, v) => {
  if (!/^\d{16}$/.test(value)) return v.cardNumberFormat;
  return null;
};

export const validateExpiryDate = (value, v) => {
  const [month, year] = value.split("/").map((part) => part.trim());
  if (!month || !year || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(year)) {
    return v.expiryFormat;
  }

  const monthNum = parseInt(month);
  if (monthNum < 1 || monthNum > 12) {
    return v.expiryFormat;
  }

  // Get last day of expiry month (day 0 of next month)
  const expDate = new Date(`20${year}`, monthNum, 0);
  const now = new Date();
  if (expDate <= now) {
    return v.cardExpired;
  }

  return null;
};

export const validateCVV = (value, v) => {
  if (!/^\d{3}$/.test(value)) return v.cvvFormat;
  return null;
};

export const validateSwishPhone = (value, v) => {
  const cleaned = value.trim().replace(/\s|-/g, "");
  const isValid =
    /^\+\d{6,15}$/.test(cleaned) || /^07\d{8}$/.test(cleaned);

  if (!isValid) {
    return v.swishPhoneFormat;
  }

  return null;
};
