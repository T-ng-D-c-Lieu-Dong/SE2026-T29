import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cancelVisit, listVisits } from "../../api/clinic";
import { describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { BookingTicketCard } from "../../components/BookingTicketCard";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { DoctorAvatar } from "../../components/DoctorAvatar";
import {
  ArrowRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardListIcon,
  InboxIcon,
} from "../../components/Icons";
import { MyPrescriptionDialog } from "../../components/MyPrescriptionDialog";
import { RescheduleDialog } from "../../components/RescheduleDialog";
import { ReviewDialog } from "../../components/ReviewDialog";
import { CardSkeletonList } from "../../components/Skeleton";
import { StatusBadge } from "../../components/StatusBadge";
import { VisitDetailDialog } from "../../components/VisitDetailDialog";
import {
  doctorLabel,
  formatMoney,
  PRESCRIPTION_STATUS_LABELS,
  RELATIONSHIP_LABELS,
} from "../../labels";
import { formatDate, formatDateTime, formatTime } from "../../time";
import type { Account, Visit, VisitStatus } from "../../types";
import { doctorDetailHref, siteHref } from "./routes";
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

/** A patient's visits presented as scannable Appointment Ticket Cards with QR check-in pass,
 * live queue progress, 1-click rebooking, rescheduling, cancelling, prescriptions, and verified reviews. */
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
  const [ticketTarget, setTicketTarget] = useState<Visit | null>(null);
  const [reviewTarget, setReviewTarget] = useState<Visit | null>(null);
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
      queryClient.invalidateQueries({ queryKey: ["doctor-directory"] }),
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
      subtitle="Quản lý phiếu khám QR, theo dõi số thứ tự trực tiếp, xem kết quả khám, đơn thuốc và đánh giá bác sĩ."
      heroActions={
        <a className="button button--primary button--sm" href={siteHref("booking")}>
          Đặt lịch mới
          <ArrowRightIcon className="button__icon" />
        </a>
      }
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
                <p className="panel__subtitle">
                  Phiếu khám mới nhất ở trên cùng · Bấm "Phiếu QR" khi đến phòng khám
                </p>
              </div>
            </div>
            <a className="button button--ghost button--sm" href={siteHref("doctors")}>
              Tìm bác sĩ khác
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
            onOpenTicket={(visit) => {
              clearFeedback();
              setTicketTarget(visit);
            }}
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
            onRequestReview={(visit) => {
              clearFeedback();
              setReviewTarget(visit);
            }}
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

      {ticketTarget ? (
        <div className="dialog-backdrop" role="presentation">
          <div
            className="dialog dialog--wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ticket-modal-title"
          >
            <div className="dialog__head">
              <h2 id="ticket-modal-title">Phiếu khám điện tử</h2>
              <button
                type="button"
                className="button button--ghost button--sm"
                onClick={() => {
                  setTicketTarget(null);
                }}
              >
                Đóng
              </button>
            </div>
            <BookingTicketCard
              visitForIcs={ticketTarget}
              data={{
                bookingCode: ticketTarget.booking_code ?? "—",
                startsAt: ticketTarget.starts_at,
                status: ticketTarget.status,
                doctor: ticketTarget.doctor,
                consultationFee: ticketTarget.consultation_fee,
                patientName: ticketTarget.patient_name ?? account.full_name,
                patientRelationship: ticketTarget.patient_relationship,
                queueNumber: ticketTarget.queue_number,
                currentQueueNumber: ticketTarget.current_queue_number,
                aheadInQueue: ticketTarget.ahead_in_queue,
                estimatedWaitMinutes: ticketTarget.estimated_wait_minutes,
              }}
            />
          </div>
        </div>
      ) : null}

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

      {reviewTarget ? (
        <ReviewDialog
          visit={reviewTarget}
          onSuccess={() => {
            setReviewTarget(null);
            setError(null);
            setNotice("Cảm ơn bạn đã gửi đánh giá xác thực cho bác sĩ!");
          }}
          onClose={() => {
            setReviewTarget(null);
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
  onOpenTicket: (visit: Visit) => void;
  onViewDetail: (visit: Visit) => void;
  onRequestReschedule: (visit: Visit) => void;
  onRequestCancel: (visit: Visit) => void;
  onViewPrescription: (visit: Visit) => void;
  onRequestReview: (visit: Visit) => void;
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
  onOpenTicket,
  onViewDetail,
  onRequestReschedule,
  onRequestCancel,
  onViewPrescription,
  onRequestReview,
  onRetry,
}: MyVisitsProps): ReactNode {
  if (isLoading) {
    return <CardSkeletonList count={3} />;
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
            : "Lịch bạn đặt sẽ hiện ở đây dạng phiếu khám điện tử kèm mã QR."}
        </p>
        {!hasFilter ? (
          <a className="button button--primary" href={siteHref("booking")}>
            Đặt lịch khám ngay
          </a>
        ) : null}
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="appointment-list">
      <div className="ticket-cards" role="table" aria-label="Lịch khám của tôi">
        <div className="sr-only" role="row">
          <span role="columnheader">Thời gian</span>
          <span role="columnheader">Bác sĩ</span>
          <span role="columnheader">Trạng thái</span>
          <span role="columnheader">Thao tác</span>
        </div>

        {visits.map((visit) => {
          const isActiveUpcoming =
            visit.status === "booked" ||
            visit.status === "checked_in" ||
            visit.status === "in_progress";
          return (
            <article
              key={visit.id}
              role="row"
              className={`visit-ticket visit-ticket--${visit.status}`}
            >
              <div className="visit-ticket__top" role="cell">
                <div className="visit-ticket__time-group">
                  {visit.queue_number ? (
                    <span className="queue-pill">STT #{visit.queue_number}</span>
                  ) : null}
                  <strong className="visit-ticket__time">{formatTime(visit.starts_at)}</strong>
                  <span className="visit-ticket__date">· {formatDate(visit.starts_at)}</span>
                </div>
                <div className="visit-ticket__badges">
                  {visit.booking_code ? (
                    <span className="visit-ticket__code">
                      Mã lịch <code className="booking-code">{visit.booking_code}</code>
                    </span>
                  ) : null}
                  <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                </div>
              </div>

              <div className="visit-ticket__body" role="cell">
                <DoctorAvatar
                  fullName={visit.doctor.full_name}
                  specialtyName={visit.doctor.specialty_name}
                  size="md"
                />
                <div className="visit-ticket__info">
                  <p className="visit-ticket__doctor">
                    <a href={doctorDetailHref(visit.doctor.id)}>{doctorLabel(visit.doctor)}</a>
                  </p>
                  <p className="visit-ticket__meta">
                    {visit.doctor.specialty_name}
                    {visit.doctor.room ? ` · ${visit.doctor.room}` : ""}
                    {visit.consultation_fee ? ` · ${formatMoney(visit.consultation_fee)}` : ""}
                  </p>
                  {visit.patient_relationship && visit.patient_name ? (
                    <p className="visit-ticket__family-tag">
                      Đặt hộ: <strong>{visit.patient_name}</strong> (
                      {RELATIONSHIP_LABELS[visit.patient_relationship]})
                    </p>
                  ) : null}
                  {visit.reason ? (
                    <p className="visit-ticket__reason">Lý do: {visit.reason}</p>
                  ) : null}
                </div>
              </div>

              <div className="visit-ticket__status-extra" role="cell">
                {visit.status === "checked_in" &&
                visit.ahead_in_queue !== undefined &&
                visit.ahead_in_queue !== null ? (
                  <div className="visit-ticket__live-bar">
                    <span className="live-dot" aria-hidden="true" />
                    <span>
                      {visit.current_queue_number
                        ? `Đang khám STT #${visit.current_queue_number} · `
                        : ""}
                      Còn <strong>{visit.ahead_in_queue} người</strong> trước bạn
                      {visit.estimated_wait_minutes !== undefined &&
                      visit.estimated_wait_minutes !== null
                        ? ` (~${visit.estimated_wait_minutes} phút)`
                        : ""}
                    </span>
                  </div>
                ) : null}

                {visit.status === "cancelled" && visit.cancel_reason ? (
                  <p className="visit-ticket__note">Lý do huỷ: {visit.cancel_reason}</p>
                ) : null}

                {visit.prescription_status ? (
                  <span className="trust-pill trust-pill--insurance">
                    {PRESCRIPTION_STATUS_LABELS[visit.prescription_status]}
                  </span>
                ) : null}

                {visit.review_rating ? (
                  <span className="trust-pill trust-pill--star">
                    Đã đánh giá ★ {visit.review_rating}/5
                  </span>
                ) : null}
              </div>

              <div className="visit-ticket__footer" role="cell">
                <div className="visit-ticket__actions">
                  {isActiveUpcoming && visit.booking_code ? (
                    <button
                      type="button"
                      className="button button--primary button--sm"
                      onClick={() => {
                        onOpenTicket(visit);
                      }}
                    >
                      Mở phiếu QR
                    </button>
                  ) : null}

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
                      <button
                        type="button"
                        className="button button--danger-ghost button--sm"
                        aria-label={`Huỷ lịch khám lúc ${formatDateTime(visit.starts_at)}`}
                        onClick={() => {
                          onRequestCancel(visit);
                        }}
                      >
                        Huỷ lịch
                      </button>
                    </>
                  ) : null}

                  {visit.prescription_status ? (
                    <button
                      type="button"
                      className="button button--ghost button--sm"
                      aria-label={`Xem đơn thuốc lần khám ${formatDateTime(visit.starts_at)}`}
                      onClick={() => {
                        onViewPrescription(visit);
                      }}
                    >
                      Xem đơn thuốc
                    </button>
                  ) : null}

                  {visit.status === "completed" && !visit.review_rating ? (
                    <button
                      type="button"
                      className="button button--primary button--sm"
                      onClick={() => {
                        onRequestReview(visit);
                      }}
                    >
                      Đánh giá bác sĩ ★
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
                      {visit.status === "completed" ? "Đặt tái khám" : "Đặt lại"}
                    </a>
                  ) : null}
                </div>

                {visit.cancellable_until ? (
                  <p className="visit-ticket__deadline">
                    Huỷ/đổi đến {formatDateTime(visit.cancellable_until)}
                  </p>
                ) : null}

                {visit.status === "booked" && !visit.cancellable_until ? (
                  <p className="visit-ticket__deadline cancel-closed">
                    Đã quá hạn huỷ/đổi. Gọi phòng khám nếu không đến được.
                  </p>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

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
