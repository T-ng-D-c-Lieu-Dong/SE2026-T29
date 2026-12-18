import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { ErrorBanner } from "./Banners";

interface FormDialogProps {
  open: boolean;
  title: string;
  submitLabel: string;
  pendingLabel: string;
  isPending: boolean;
  /** The button that closes without saving; "Huỷ" unless that reads like the action. */
  cancelLabel?: string;
  /** "danger" for a submit that undoes something, such as cancelling a visit. */
  tone?: "primary" | "danger";
  /** Wider, for a form with rows of fields such as a prescription. */
  wide?: boolean;
  /** Why the last submit failed, shown above the buttons. */
  error?: { message: string; traceId?: string } | null;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}

/** A modal form, such as editing a doctor: fields, then a close button (Huỷ) and the submit
 * button. Escape and the close button close it, except while it is saving. */
export function FormDialog({
  open,
  title,
  submitLabel,
  pendingLabel,
  isPending,
  cancelLabel = "Huỷ",
  tone = "primary",
  wide = false,
  error,
  onSubmit,
  onCancel,
  children,
}: FormDialogProps): ReactNode {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (open) {
      formRef.current?.querySelector<HTMLElement>("input, select, textarea")?.focus();
    }
  }, [open]);

  if (!open) {
    return null;
  }

  function cancel(): void {
    if (!isPending) {
      onCancel();
    }
  }

  return (
    <div
      className="dialog-overlay"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          cancel();
        }
      }}
    >
      <div
        className={wide ? "dialog dialog--form dialog--wide" : "dialog dialog--form"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId}>{title}</h2>
        <form
          ref={formRef}
          className="stack-form dialog__form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          {children}
          {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
          <div className="dialog__actions">
            <button type="button" className="button button--ghost" onClick={cancel}>
              {cancelLabel}
            </button>
            <button type="submit" className={`button button--${tone}`} disabled={isPending}>
              {isPending ? pendingLabel : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
