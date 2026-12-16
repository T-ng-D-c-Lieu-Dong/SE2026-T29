import { useEffect, useId, useRef, type ReactNode } from "react";

interface ViewDialogProps {
  title: string;
  onClose: () => void;
  /** Wider, for a table such as a prescription's medicines. */
  wide?: boolean;
  /** Buttons that act on what is shown, before "Đóng". */
  actions?: ReactNode;
  children: ReactNode;
}

/** A modal to read something, such as a prescription, closed by its button or Escape. */
export function ViewDialog({
  title,
  onClose,
  wide = false,
  actions,
  children,
}: ViewDialogProps): ReactNode {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div
      className="dialog-overlay"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          onClose();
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
        <div className="dialog__body">{children}</div>
        <div className="dialog__actions">
          {actions}
          <button ref={closeRef} type="button" className="button button--ghost" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
