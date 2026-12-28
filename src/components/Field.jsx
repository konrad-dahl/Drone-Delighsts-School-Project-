// File: src/components/Field.jsx

/**
 * @typedef {{ name: string, label: string, error?: string | null, multiline?: boolean }
 *   & import("react").InputHTMLAttributes<HTMLInputElement | HTMLTextAreaElement>} FieldProps
 */

// A labelled input or textarea with its error line, wired for screen readers.
const Field = (/** @type {FieldProps} */ { name, label, error, multiline = false, ...rest }) => {
  const id = `field-${name}`;
  const Control = multiline ? "textarea" : "input";
  return (
    <div className={`field${error ? " has-error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <Control
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...rest}
      />
      <span className="field-error" id={`${id}-error`} role={error ? "alert" : undefined}>
        {error}
      </span>
    </div>
  );
};

export default Field;
