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
import { RescheduleDialog } from "../../components/RescheduleDialog";
import { StatusBadge } from "../../components/StatusBadge";
import { VisitDetailDialog } from "../../components/VisitDetailDialog";
import { doctorLabel, PRESCRIPTION_STATUS_LABELS } from "../../labels";
import { formatDate, formatDateTime, formatTime } from "../../time";
import type { Account, Visit, VisitStatus } from "../../types";
import { siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

const PAGE_SIZE = 10;

type VisitTab = "all" | "upcoming" | "completed" | "cancelled";

const VISIT_TABS: { id: VisitTab; label: string }[] = [
  { id: "all", label: "Tất cả" },
  { id: "upcoming", label: "Sắp tới" },
  { id: "completed", label: "Đã khám" },
  { id: "cancelled", label: "Đã huỷ" },
];

interface VisitFilters {
  status?: VisitStatus;
  upcoming?: boolean;
  q?: string;
}

function tabFilters(tab: VisitTab, search: string): VisitFilters {
  const q = search.trim() || undefined;
  switch (tab) {
    case "upcoming":
      return { upcoming: true, q };
    case "completed":
      return { status: "completed", q };
    case "cancelled":
      return { status: "cancelled", q };
    default:
      return { q };
  }
}

/** A patient's visits: filtering, details/notes, rescheduling, cancelling, and prescriptions. */
export function MyVisitsPage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const [tab, setTab] = useState<VisitTab>("all");
  const [search, setSearch] = useState("");
  const [cancelTarget, setCancelTarget] = useState<Visit | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [rescheduleTarget, setRescheduleTarget] = useState<Visit | null>(null);
  const [detailTarget, setDetailTarget] = useState<Visit | null>(null);
  const [prescriptionVisit, setPrescriptionVisit] = useState<Visit | null>(null);
  const [page, setPage] = useState(0);

  const filters = tabFilters(tab, search);
  const visitsQuery = useQuery({
    queryKey: ["visits", page, tab, search.trim()],
    queryFn: () => listVisits(PAGE_SIZE, page * PAGE_SIZE, filters),
  });

  function clearFeedback(): void {
    setNotice(null);
    setError(null);
  }

  async function refresh(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
      queryClient.invalidateQueries({ queryKey: ["doctor-available-days"] }),
      queryClient.invalidateQueries({ queryKey: ["visits"] }),
    ]);
  }

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => cancelVisit(id, reason),
    onSuccess: () => {
      setError(null);
      setNotice("Đã huỷ lịch khám.");
      setCancelTarget(null);
      setCancelReason("");
      void refresh();
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(describeError(mutationError));
      setCancelTarget(null);
      setCancelReason("");
      void queryClient.invalidateQueries({ queryKey: ["visits"] });
    },
  });

  return (
    <SiteFrame
      account={account}
      page="visits"
      title={`Xin chào, ${account.full_name}`}
      subtitle="Lịch khám của bạn: theo dõi, đổi lịch, sửa ghi chú, huỷ lịch và xem đơn thuốc."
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

          <div className="visits-toolbar">
            <div className="filter-tabs" role="tablist" aria-label="Lọc theo trạng thái">
              {VISIT_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={`filter-tab${tab === item.id ? " filter-tab--active" : ""}`}
                  onClick={() => {
                    setTab(item.id);
                    setPage(0);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="search-inline">
              <span className="sr-only">Tìm mã lịch hoặc bác sĩ</span>
              <input
                type="search"
                placeholder="Tìm mã lịch, bác sĩ…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
              />
            </label>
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
            hasFilter={tab !== "all" || search.trim() !== ""}
            page={page}
            onPageChange={setPage}
            onViewDetail={(visit) => {
              clearFeedback();
              setDetailTarget(visit);
            }}
            onRequestReschedule={(visit) => {
              clearFeedback();
              setRescheduleTarget(visit);
            }}
            onRequestCancel={(visit) => {
              clearFeedback();
              setCancelReason("");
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
            cancelMutation.mutate({ id: cancelTarget.id, reason: cancelReason });
          }
        }}
        onCancel={() => {
          setCancelTarget(null);
          setCancelReason("");
        }}
      >
        <label className="field">
          <span>Lý do huỷ (không bắt buộc)</span>
          <input
            type="text"
            maxLength={200}
            placeholder="Ví dụ: Bận đột xuất"
            value={cancelReason}
            onChange={(event) => {
              setCancelReason(event.target.value);
            }}
          />
        </label>
      </ConfirmDialog>

      {rescheduleTarget ? (
        <RescheduleDialog
          visit={rescheduleTarget}
          onSuccess={(updated) => {
            setRescheduleTarget(null);
            setError(null);
            setNotice(`Đã đổi lịch sang ${formatDateTime(updated.starts_at)}.`);
          }}
          onClose={() => {
            setRescheduleTarget(null);
          }}
        />
      ) : null}

      {detailTarget ? (
        <VisitDetailDialog
          visit={detailTarget}
          onUpdated={() => {
            setDetailTarget(null);
            setError(null);
            setNotice("Đã cập nhật ghi chú lịch khám.");
          }}
          onClose={() => {
            setDetailTarget(null);
          }}
        />
      ) : null}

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
  hasFilter: boolean;
  page: number;
  onPageChange: (page: number) => void;
  onViewDetail: (visit: Visit) => void;
  onRequestReschedule: (visit: Visit) => void;
  onRequestCancel: (visit: Visit) => void;
  onViewPrescription: (visit: Visit) => void;
  onRetry: () => void;
}

function MyVisits({
  visits,
  total,
  isLoading,
  error,
  hasFilter,
  page,
  onPageChange,
  onViewDetail,
  onRequestReschedule,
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
        <p className="empty__title">
          {hasFilter ? "Không tìm thấy lịch khám phù hợp." : "Bạn chưa có lịch khám nào."}
        </p>
        <p className="empty__hint">
          {hasFilter
            ? "Thử đổi bộ lọc hoặc xoá từ khoá tìm kiếm."
            : "Lịch bạn đặt sẽ hiện ở đây cùng mã lịch."}
        </p>
        {!hasFilter ? (
          <a className="button button--ghost" href={siteHref("booking")}>
            Đặt lịch khám
          </a>
        ) : null}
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
                {visit.queue_number ? (
                  <span className="badge badge--checked_in">STT #{visit.queue_number}</span>
                ) : null}{" "}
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
                {visit.reason ? <span className="cell-meta">Lý do: {visit.reason}</span> : null}
              </td>
              <td data-label="Trạng thái">
                <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                {visit.status === "checked_in" &&
                visit.ahead_in_queue !== undefined &&
                visit.ahead_in_queue !== null ? (
                  <span className="cell-meta live-queue-note">
                    {visit.current_queue_number
                      ? `Đang khám STT #${visit.current_queue_number} · `
                      : ""}
                    Còn {visit.ahead_in_queue} người trước bạn
                    {visit.estimated_wait_minutes !== undefined &&
                    visit.estimated_wait_minutes !== null
                      ? ` (~${visit.estimated_wait_minutes} phút)`
                      : ""}
                  </span>
                ) : null}
                {visit.status === "checked_in" && visit.ahead_in_queue !== undefined && visit.ahead_in_queue !== null ? (
                  <span className="cell-meta live-queue-note">
                    {visit.current_queue_number
                      ? `Đang khám STT #${visit.current_queue_number} · `
                      : ""}
                    Còn {visit.ahead_in_queue} người trước bạn
                    {visit.estimated_wait_minutes !== undefined && visit.estimated_wait_minutes !== null
                      ? ` (~${visit.estimated_wait_minutes} phút)`
                      : ""}
                  </span>
                ) : null}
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
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  onClick={() => {
                    onViewDetail(visit);
                  }}
                >
                  Chi tiết
                </button>
                {visit.cancellable_until ? (
                  <>
                    <button
                      type="button"
                      className="button button--ghost button--sm"
                      onClick={() => {
                        onRequestReschedule(visit);
                      }}
                    >
                      Đổi lịch
                    </button>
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
                        Huỷ/đổi đến {formatDateTime(visit.cancellable_until)}
                      </span>
                    </div>
                  </>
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
                {visit.status === "completed" || visit.status === "cancelled" ? (
                  <a
                    className="button button--ghost button--sm"
                    href={siteHref("booking", {
                      specialty: visit.doctor.specialty_id,
                      doctor: visit.doctor.id,
                    })}
                  >
                    Đặt lại
                  </a>
                ) : null}
                {visit.status === "booked" && !visit.cancellable_until ? (
                  <span className="cell-meta cancel-closed">
                    Đã quá hạn huỷ/đổi. Gọi phòng khám nếu không đến được.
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
