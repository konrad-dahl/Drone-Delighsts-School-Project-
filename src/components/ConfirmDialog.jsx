// A confirmation in a native <dialog>: the browser traps focus, Escape cancels, and focus returns to the opener.
import { useEffect, useRef } from "react";

const ConfirmDialog = ({ open, title, text, error, confirmLabel, cancelLabel, busy, onConfirm, onCancel }) => {
  const dialog = useRef(null);

  useEffect(() => {
    const el = dialog.current;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="confirm"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-text"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id="confirm-title">{title}</h2>
      <p id="confirm-text" className="muted">
        {text}
      </p>
      <p className="form-status is-error" role="alert">
        {error}
      </p>
      <div className="confirm-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
};

export default ConfirmDialog;
