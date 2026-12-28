// File: src/api/accountService.js
// The signed-in person's own account: delivery profile, data download, the two deletions.

import { ANSWER_TIMEOUT_MS, API_BASE, apiError, JSON_HEADERS } from "./base";

/** @typedef {import("./base").AuthFetch} AuthFetch */

/**
 * Saves the delivery details. Resolves to the updated user.
 *
 * @param {AuthFetch} authFetch
 * @param {import("../../server/rules.js").Delivery} fields
 * @returns {Promise<import("../../server/data.js").PublicUser>}
 */
export const saveProfile = async (authFetch, fields) => {
  const res = await authFetch(`${API_BASE}/users/me`, {
    method: "PUT",
    headers: JSON_HEADERS,
    body: JSON.stringify(fields),
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
  });
  if (!res.ok) throw await apiError(res, "Saving the profile");
  return await res.json();
};

/** Everything the site holds about the person, as a JSON Blob. */
export const fetchMyData = async (/** @type {AuthFetch} */ authFetch) => {
  const res = await authFetch(`${API_BASE}/users/me/export`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw await apiError(res, "Downloading the data");
  return await res.blob();
};

/** Deletes the orders and the profile on this site. The shared sign-in stays. */
export const deleteMyData = async (/** @type {AuthFetch} */ authFetch) => {
  const res = await authFetch(`${API_BASE}/users/me/data`, { method: "DELETE", headers: { Accept: "application/json" } });
  if (!res.ok) throw await apiError(res, "Deleting the data");
};

/** Deletes the orders, the profile and the shared sign-in account. A 502 means the data is gone and the sign-in account is not: call it again. */
export const deleteMyAccount = async (/** @type {AuthFetch} */ authFetch) => {
  const res = await authFetch(`${API_BASE}/users/me`, { method: "DELETE", headers: { Accept: "application/json" } });
  if (!res.ok) throw await apiError(res, "Deleting the account");
};
