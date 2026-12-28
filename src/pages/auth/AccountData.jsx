// "Your data": what the site keeps, the download of it, and the deletion of the account behind a confirmation.

import { useState } from "react";
import { useAppAuth } from "@konrad-dahl/clerk-kit/react";
import ConfirmDialog from "../../components/ConfirmDialog";
import { dictionary } from "../../i18n/dictionary";
import { deleteMyAccount, fetchMyData } from "../../api/accountService";
import { ApiError } from "../../api/base";
import { saveBlob } from "../../utils/download";

const AccountData = (/** @type {{ lang: import("../../i18n/dictionary").Lang, onDeleted: () => void }} */ { lang, onDeleted }) => {
  const t = dictionary[lang];
  const { authFetch, signOut } = useAppAuth();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [confirming, setConfirming] = useState(false);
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

  const remove = async () => {
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteMyAccount(authFetch);
    } catch (error) {
      // 502: the orders and the profile are gone and the sign-in account is not; the same button tries again.
      setDeleteError(error instanceof ApiError && error.status === 502 ? t.profile.deleteIdentityFailed : t.profile.deleteFailed);
      setDeleting(false);
      return;
    }
    onDeleted();
    try {
      await signOut();
    } catch {
      // the sign-in account is gone, so there may be no session left to end
    }
  };

  return (
    <section className="data-block" aria-labelledby="data-title">
      <h2 id="data-title">{t.profile.dataTitle}</h2>
      <p className="muted">{t.profile.dataText}</p>
      <div className="data-actions">
        <button type="button" className="btn btn-quiet" onClick={download} disabled={downloading}>
          {downloading ? t.profile.downloading : t.profile.download}
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-danger-quiet"
          onClick={() => {
            setDeleteError("");
            setConfirming(true);
          }}
        >
          {t.profile.deleteButton}
        </button>
      </div>
      <p className="form-status is-error" role="alert">
        {downloadError ? t.profile.downloadFailed : ""}
      </p>
      <ConfirmDialog
        open={confirming}
        title={t.profile.deleteTitle}
        text={t.profile.deleteText}
        error={deleteError}
        confirmLabel={deleting ? t.profile.deleting : t.profile.deleteConfirm}
        cancelLabel={t.profile.deleteCancel}
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
};

export default AccountData;
