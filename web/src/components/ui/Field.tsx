import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import { cx } from "./cx";

type ControlProps = {
  id?: string;
  className?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false" | "grammar" | "spelling";
};

export type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** One input, select or textarea, or a component that forwards these props. */
  children: ReactElement<ControlProps>;
};

export function Field({ label, hint, error, children }: FieldProps) {
  const generatedId = useId();
  const id = children.props.id ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = cx(children.props["aria-describedby"], hintId, errorId);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold">
        {label}
      </label>
      {cloneElement(children, {
        id,
        className: cx("field-control", children.props.className),
        "aria-describedby": describedBy || undefined,
        "aria-invalid": error ? true : children.props["aria-invalid"],
      })}
      {hint && (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-semibold text-danger"
        >
          {error}
        </p>
      )}
    </div>
  );
}
