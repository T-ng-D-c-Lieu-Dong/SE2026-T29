import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cancelVisit, listVisits } from "../../api/clinic";
import { describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  ArrowRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardListIcon,
  InboxIcon,
} from "../../components/Icons";
import { MyPrescriptionDialog } from "../../components/MyPrescriptionDialog";
import { StatusBadge } from "../../components/StatusBadge";
import { doctorLabel, PRESCRIPTION_STATUS_LABELS } from "../../labels";
import { formatDate, formatDateTime, formatTime } from "../../time";
import type { Account, Visit } from "../../types";
import { siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

const PAGE_SIZE = 10;

/** A patient's visits, newest first: cancelling one, and reading a visit's prescription. */
export function MyVisitsPage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Visit | null>(null);
  const [prescriptionVisit, setPrescriptionVisit] = useState<Visit | null>(null);
  const [page, setPage] = useState(0);

  const visitsQuery = useQuery({
    queryKey: ["visits", page],
    queryFn: () => listVisits(PAGE_SIZE, page * PAGE_SIZE),
  });

  function clearFeedback(): void {
    setNotice(null);
    setError(null);
  }

  async function refresh(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
      queryClient.invalidateQueries({ queryKey: ["visits"] }),
    ]);
  }

  const cancelMutation = useMutation({
    mutationFn: cancelVisit,
    onSuccess: () => {
      setError(null);
      setNotice("Đã huỷ lịch khám.");
      setCancelTarget(null);
      void refresh();
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(describeError(mutationError));
      setCancelTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["visits"] });
    },
  });

  return (
    <SiteFrame
      account={account}
      page="visits"
      title={`Xin chào, ${account.full_name}`}
      subtitle="Lịch khám của bạn, mới nhất ở trên cùng: mã lịch, huỷ lịch và đơn thuốc sau khi khám."
    >
      <main className="container layout layout--single">
        <section className="panel panel--appointments" aria-labelledby="visits-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <ClipboardListIcon />
              </span>
              <div>
                <h2 id="visits-heading">Lịch khám của tôi</h2>
                <p className="panel__subtitle">Lịch mới nhất ở trên cùng</p>
              </div>
            </div>
            <a className="button button--primary button--sm" href={siteHref("booking")}>
              Đặt lịch mới
              <ArrowRightIcon className="button__icon" />
            </a>
          </div>
          {notice || error ? (
            <div className="feedback">
              {notice ? <StatusBanner message={notice} /> : null}
              {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
            </div>
          ) : null}
          <MyVisits
            visits={visitsQuery.data?.items}
            total={visitsQuery.data?.total ?? 0}
            isLoading={visitsQuery.isPending}
            error={visitsQuery.error ? describeError(visitsQuery.error) : null}
            page={page}
            onPageChange={setPage}
            onRequestCancel={(visit) => {
              clearFeedback();
              setCancelTarget(visit);
            }}
            onViewPrescription={setPrescriptionVisit}
            onRetry={() => {
              void visitsQuery.refetch();
            }}
          />
        </section>
      </main>

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Huỷ lịch khám này?"
        description={
          cancelTarget ? (
            <>
              Lịch với <strong>{doctorLabel(cancelTarget.doctor)}</strong> lúc{" "}
              <strong>{formatDateTime(cancelTarget.starts_at)}</strong> sẽ bị huỷ và giờ khám được
              trả lại cho người khác.
            </>
          ) : null
        }
        confirmLabel="Xác nhận huỷ"
        pendingLabel="Đang huỷ…"
        isPending={cancelMutation.isPending}
        onConfirm={() => {
          if (cancelTarget) {
            cancelMutation.mutate(cancelTarget.id);
          }
        }}
        onCancel={() => {
          setCancelTarget(null);
        }}
      />
      {prescriptionVisit ? (
        <MyPrescriptionDialog
          visit={prescriptionVisit}
          onClose={() => {
            setPrescriptionVisit(null);
          }}
        />
      ) : null}
    </SiteFrame>
  );
}

interface MyVisitsProps {
  visits: Visit[] | undefined;
  total: number;
  isLoading: boolean;
  error: ErrorDescription | null;
  page: number;
  onPageChange: (page: number) => void;
  onRequestCancel: (visit: Visit) => void;
  onViewPrescription: (visit: Visit) => void;
  onRetry: () => void;
}

function MyVisits({
  visits,
  total,
  isLoading,
  error,
  page,
  onPageChange,
  onRequestCancel,
  onViewPrescription,
  onRetry,
}: MyVisitsProps): ReactNode {
  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải lịch khám…
      </p>
    );
  }
  if (error) {
    return <ErrorBanner message={error.message} traceId={error.traceId} onRetry={onRetry} />;
  }
  if (!visits || visits.length === 0) {
    return (
      <div className="empty">
        <span className="empty__icon" aria-hidden="true">
          <InboxIcon />
        </span>
        <p className="empty__title">Bạn chưa có lịch khám nào.</p>
        <p className="empty__hint">Lịch bạn đặt sẽ hiện ở đây cùng mã lịch.</p>
        <a className="button button--ghost" href={siteHref("booking")}>
          Đặt lịch khám
        </a>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="appointment-list">
      <table className="table">
        <caption className="sr-only">Lịch khám của tôi</caption>
        <thead>
          <tr>
            <th scope="col">Thời gian</th>
            <th scope="col">Bác sĩ</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">
              <span className="sr-only">Thao tác</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visits.map((visit) => (
            <tr key={visit.id} className={`appointment-row appointment-row--${visit.status}`}>
              <td data-label="Thời gian">
                <span className="cell-time">{formatTime(visit.starts_at)}</span>
                <span className="cell-date"> · {formatDate(visit.starts_at)}</span>
                {visit.booking_code ? (
                  <span className="cell-meta">
                    Mã lịch <code className="booking-code">{visit.booking_code}</code>
                  </span>
                ) : null}
              </td>
              <td data-label="Bác sĩ">
                <span className="cell-strong">{doctorLabel(visit.doctor)}</span>
                <span className="cell-meta">
                  {visit.doctor.specialty_name}
                  {visit.doctor.room ? ` · ${visit.doctor.room}` : ""}
                </span>
              </td>
              <td data-label="Trạng thái">
                <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                {visit.status === "cancelled" && visit.cancel_reason ? (
                  <span className="cell-meta">Lý do: {visit.cancel_reason}</span>
                ) : null}
                {visit.prescription_status ? (
                  <span className="cell-meta">
                    {PRESCRIPTION_STATUS_LABELS[visit.prescription_status]}
                  </span>
                ) : null}
              </td>
              <td className="table__actions">
                {visit.cancellable_until ? (
                  <div className="cancel-cell">
                    <button
                      type="button"
                      className="button button--danger-ghost"
                      aria-label={`Huỷ lịch khám lúc ${formatDateTime(visit.starts_at)}`}
                      onClick={() => {
                        onRequestCancel(visit);
                      }}
                    >
                      Huỷ lịch
                    </button>
                    <span className="cell-meta">
                      Huỷ được đến {formatDateTime(visit.cancellable_until)}
                    </span>
                  </div>
                ) : null}
                {visit.prescription_status ? (
                  <button
                    type="button"
                    className="button button--ghost"
                    aria-label={`Xem đơn thuốc lần khám ${formatDateTime(visit.starts_at)}`}
                    onClick={() => {
                      onViewPrescription(visit);
                    }}
                  >
                    Xem đơn thuốc
                  </button>
                ) : null}
                {visit.status === "booked" && !visit.cancellable_until ? (
                  // Say why there is no button: the patient would otherwise look for it.
                  <span className="cell-meta cancel-closed">
                    Đã quá hạn huỷ. Gọi phòng khám nếu không đến được.
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {total > PAGE_SIZE ? (
        <nav className="pagination" aria-label="Phân trang lịch khám">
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
            Trang {page + 1}/{totalPages} · {total} lịch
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
      ) : null}
    </div>
  );
}
