// "Your data": what the site keeps, the download of it, and two deletions behind a confirmation each: this site's data
// alone, or this site's data and the shared sign-in.

import { useState } from "react";
import { useAppAuth } from "@konrad-dahl/clerk-kit/react";
import ConfirmDialog from "../../components/ConfirmDialog";
import { dictionary } from "../../i18n/dictionary";
import { deleteMyAccount, deleteMyData, fetchMyData } from "../../api/accountService";
import { ApiError } from "../../api/base";
import { saveBlob } from "../../utils/download";

/** @typedef {"data" | "signIn"} Deletion */
/** @typedef {Deletion | "dataStillSignedIn"} Deleted  what the page says afterwards */

/**
 * @param {object} props
 * @param {import("../../i18n/dictionary").Lang} props.lang
 * @param {(deleted: Deleted) => void} props.onDeleted
 */
const AccountData = ({ lang, onDeleted }) => {
  const t = dictionary[lang];
  const { authFetch, signOut } = useAppAuth();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [confirming, setConfirming] = useState(/** @type {Deletion | null} */ (null));
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const download = async () => {
    setDownloading(true);
    setDownloadError(false);
    try {
      saveBlob(await fetchMyData(authFetch), "drone-delights-data.json");
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  };

  const ask = (/** @type {Deletion} */ deletion) => {
    setDeleteError("");
    setConfirming(deletion);
  };

  const remove = async (/** @type {Deletion} */ deletion) => {
    setDeleting(true);
    setDeleteError("");
    try {
      await (deletion === "data" ? deleteMyData : deleteMyAccount)(authFetch);
    } catch (error) {
      // 502: the orders and the profile are gone and the sign-in account is not; the same button tries again.
      if (error instanceof ApiError && error.status === 502) setDeleteError(t.profile.deleteIdentityFailed);
      else setDeleteError(deletion === "data" ? t.profile.deleteDataFailed : t.profile.deleteSignInFailed);
      setDeleting(false);
      return;
    }
    onDeleted(deletion);
    try {
      await signOut();
    } catch {
      // With the sign-in account gone there may be no session left to end. Otherwise the person is still signed in.
      if (deletion === "data") onDeleted("dataStillSignedIn");
    }
  };

  const dialog =
    confirming === "signIn"
      ? { title: t.profile.deleteSignInTitle, text: t.profile.deleteSignInText, confirm: t.profile.deleteSignInConfirm }
      : { title: t.profile.deleteDataTitle, text: t.profile.deleteDataText, confirm: t.profile.deleteDataConfirm };

  return (
    <section className="data-block" aria-labelledby="data-title">
      <h2 id="data-title">{t.profile.dataTitle}</h2>
      <p className="muted">{t.profile.dataText}</p>
      <p>{t.profile.sharedSignInText}</p>
      <div className="data-actions">
        <button type="button" className="btn btn-quiet" onClick={download} disabled={downloading}>
          {downloading ? t.profile.downloading : t.profile.download}
        </button>
        <button type="button" className="btn btn-quiet btn-danger-quiet" onClick={() => ask("data")}>
          {t.profile.deleteDataButton}
        </button>
        <button type="button" className="btn btn-quiet btn-danger-quiet" onClick={() => ask("signIn")}>
          {t.profile.deleteSignInButton}
        </button>
      </div>
      <p className="form-status is-error" role="alert">
        {downloadError ? t.profile.downloadFailed : ""}
      </p>
      <ConfirmDialog
        open={confirming !== null}
        title={dialog.title}
        text={dialog.text}
        error={deleteError}
        confirmLabel={deleting ? t.profile.deleting : dialog.confirm}
        cancelLabel={t.profile.deleteCancel}
        busy={deleting}
        onConfirm={() => confirming && remove(confirming)}
        onCancel={() => setConfirming(null)}
      />
    </section>
  );
};

export default AccountData;
