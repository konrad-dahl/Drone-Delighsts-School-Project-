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
  if (!/^\d{3}\s?\d{2}$/.test(value.trim())) {
    return v.postalCodeFormat;
  }
  return null;
};

// === Phone Validators ===
export const validatePhoneNumber = (value, v) => {
  const cleaned = value.trim().replace(/\s|-/g, "");

  const isIntl = /^\+\d{6,15}$/.test(cleaned);
  const isLocal = /^07\d{8}$/.test(cleaned);

  if (!isIntl && !isLocal) {
    return v.phoneFormat;
  }

  return null;
};

// === Payment Validators ===
// The browser asks for the last four digits of a card and nothing else. A full number, an expiry date and a CVC are
// never read, sent or stored.
export const validateCardLast4 = (value, v) => {
  if (!/^\d{4}$/.test(value.trim())) return v.last4Format;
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
