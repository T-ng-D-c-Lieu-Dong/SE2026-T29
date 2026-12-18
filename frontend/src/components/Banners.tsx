import type { ReactNode } from "react";
import { AlertCircleIcon, AlertTriangleIcon, CheckCircleIcon, RefreshIcon } from "./Icons";

interface ErrorBannerProps {
  message: string;
  traceId?: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorBanner({
  message,
  traceId,
  onRetry,
  retryLabel = "Thử lại",
}: ErrorBannerProps): ReactNode {
  return (
    <div className="banner banner--error" role="alert">
      <span className="banner__icon" aria-hidden="true">
        <AlertCircleIcon />
      </span>
      <div className="banner__body">
        <p className="banner__message">{message}</p>
        {traceId ? <p className="banner__meta">Trace: {traceId}</p> : null}
      </div>
      {onRetry ? (
        <button type="button" className="button button--ghost button--sm" onClick={onRetry}>
          <RefreshIcon />
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

interface StatusBannerProps {
  message: string;
}

export function StatusBanner({ message }: StatusBannerProps): ReactNode {
  return (
    <div className="banner banner--success" role="status">
      <span className="banner__icon" aria-hidden="true">
        <CheckCircleIcon />
      </span>
      <p className="banner__message">{message}</p>
    </div>
  );
}

/** Something to act on soon, that is not an error: medicines running low. */
export function WarningBanner({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="banner banner--warning">
      <span className="banner__icon" aria-hidden="true">
        <AlertTriangleIcon />
      </span>
      <div className="banner__body">{children}</div>
    </div>
  );
}
