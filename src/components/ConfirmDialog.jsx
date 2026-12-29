// A confirmation in a native <dialog>: the browser traps focus, Escape cancels, and focus returns to the opener.
import { useEffect, useId, useRef } from "react";

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {string} props.title
 * @param {string} props.text
 * @param {string} props.error
 * @param {string} props.confirmLabel
 * @param {string} props.cancelLabel
 * @param {boolean} props.busy
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onCancel
 */
const ConfirmDialog = ({ open, title, text, error, confirmLabel, cancelLabel, busy, onConfirm, onCancel }) => {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  // A page can hold more than one of these, so each names its own heading and text.
  const id = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="confirm"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id={`${id}-title`}>{title}</h2>
      <p id={`${id}-text`} className="muted">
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
