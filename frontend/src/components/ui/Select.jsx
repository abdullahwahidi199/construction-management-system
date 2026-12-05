import { translate } from "../../i18n";
import { useLanguage } from "../../hooks/useLanguage";
import {
  fieldControlClass,
  fieldControlErrorClass,
  fieldErrorClass,
  fieldLabelClass,
  RequiredMark,
} from "./formStyles.jsx";

export default function Select({
  label,
  value,
  onChange,
  options = [],
  className = "",
  placeholder,
  disabled = false,
  error,
  required = false,
}) {
  useLanguage();
  return (
    <label className={`block ${className}`}>
      {label && (
        <div className={fieldLabelClass}>
          {translate(label)} {required && <RequiredMark />}
        </div>
      )}

      <select
        value={value ?? ""}
        disabled={disabled}
        required={required}
        onChange={(e) => onChange?.(e.target.value)}
        className={`${fieldControlClass} ${error ? fieldControlErrorClass : ""}`}
      >
        {placeholder && <option value="">{placeholder}</option>}

        {options.map((o) => (
          <option
            key={o.value}
            value={o.value}
            className="
              bg-[var(--card)]
              text-[var(--text)]
            "
          >
            {translate(o.label)}
          </option>
        ))}
      </select>
      {error && <p className={fieldErrorClass}>{error}</p>}
    </label>
  );
}
