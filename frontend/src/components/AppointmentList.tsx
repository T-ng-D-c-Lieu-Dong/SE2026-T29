import type { ReactNode } from "react";
import type { Appointment, AppointmentList } from "../types";
import type { ErrorDescription } from "../api/client";
import { formatDate, formatDateTime, formatTime } from "../time";
import { ErrorBanner } from "./Banners";
import { ChevronLeftIcon, ChevronRightIcon, InboxIcon } from "./Icons";

interface AppointmentListProps {
  data: AppointmentList | undefined;
  isLoading: boolean;
  error: ErrorDescription | null;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onRequestCancel: (appointment: Appointment) => void;
  onRetry: () => void;
}

const AVATAR_TONES = 6;

function statusLabel(status: Appointment["status"]): string {
  return status === "booked" ? "Đã đặt" : "Đã huỷ";
}

/** First letter of the given name, which comes last in Vietnamese names. */
function initial(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = Array.from(words[words.length - 1] ?? "")[0];
  return first ? first.toLocaleUpperCase("vi") : "?";
}

/** Stable colour for a customer, so the same name always gets the same avatar. */
function avatarTone(name: string): number {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash % AVATAR_TONES;
}

export function AppointmentList({
  data,
  isLoading,
  error,
  page,
  pageSize,
  onPageChange,
  onRequestCancel,
  onRetry,
}: AppointmentListProps): ReactNode {
  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải danh sách lịch…
      </p>
    );
  }

  if (error) {
    return <ErrorBanner message={error.message} traceId={error.traceId} onRetry={onRetry} />;
  }

  if (!data || data.items.length === 0) {
    return (
      <div className="empty">
        <span className="empty__icon" aria-hidden="true">
          <InboxIcon />
        </span>
        <p className="empty__title">Chưa có lịch nào được đặt.</p>
        <p className="empty__hint">Lịch bạn đặt sẽ hiện ở đây.</p>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(data.total / pageSize));

  return (
    <div className="appointment-list">
      <table className="table">
        <caption className="sr-only">Danh sách lịch hẹn</caption>
        <thead>
          <tr>
            <th scope="col">Khách hàng</th>
            <th scope="col">Thời gian</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">
              <span className="sr-only">Thao tác</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((appointment) => (
            <tr
              key={appointment.id}
              className={`appointment-row appointment-row--${appointment.status}`}
            >
              <td data-label="Khách hàng">
                <div className="customer">
                  <span
                    className={`avatar avatar--tone-${avatarTone(appointment.customer_name)}`}
                    aria-hidden="true"
                  >
                    {initial(appointment.customer_name)}
                  </span>
                  <span className="cell-strong">{appointment.customer_name}</span>
                </div>
              </td>
              <td data-label="Thời gian">
                <span className="cell-time">{formatTime(appointment.starts_at)}</span>
                <span className="cell-date"> · {formatDate(appointment.starts_at)}</span>
                <span className="cell-meta">Tạo lúc {formatDateTime(appointment.created_at)}</span>
              </td>
              <td data-label="Trạng thái">
                <span className={`badge badge--${appointment.status}`}>
                  {statusLabel(appointment.status)}
                </span>
              </td>
              <td className="table__actions">
                {appointment.status === "booked" ? (
                  <button
                    type="button"
                    className="button button--danger-ghost"
                    aria-label={`Huỷ lịch của ${appointment.customer_name}`}
                    onClick={() => {
                      onRequestCancel(appointment);
                    }}
                  >
                    Huỷ lịch
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <nav className="pagination" aria-label="Phân trang danh sách lịch">
        <button
          type="button"
          className="button button--ghost"
          disabled={page === 0}
          onClick={() => {
            onPageChange(page - 1);
          }}
        >
          <ChevronLeftIcon />
          Trang trước
        </button>
        <span className="pagination__status">
          Trang {page + 1}/{totalPages} · {data.total} lịch
        </span>
        <button
          type="button"
          className="button button--ghost"
          disabled={page + 1 >= totalPages}
          onClick={() => {
            onPageChange(page + 1);
          }}
        >
          Trang sau
          <ChevronRightIcon />
        </button>
      </nav>
    </div>
  );
}
