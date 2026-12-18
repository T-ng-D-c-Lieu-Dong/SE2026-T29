import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { advanceVisit, fetchStaffVisits, fetchVisitDays, type VisitStep } from "../../api/clinic";
import { describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ClipboardListIcon, RefreshIcon } from "../../components/Icons";
import { StatusBadge } from "../../components/StatusBadge";
import { VisitDayStrip } from "../../components/VisitDayStrip";
import { goTo } from "../../hashRoute";
import { formatTime, todayInBookingZone } from "../../time";
import type { Account, StaffVisit } from "../../types";
import { DoctorLayout } from "./DoctorLayout";

export function DoctorQueuePage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => todayInBookingZone());
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);

  const today = todayInBookingZone();
  const visitsQuery = useQuery({
    queryKey: ["staff-visits", date, ""],
    queryFn: () => fetchStaffVisits(date),
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
  const daysQuery = useQuery({
    queryKey: ["staff-visits", "days", ""],
    queryFn: () => fetchVisitDays(),
    refetchInterval: 60_000,
  });

  const stepMutation = useMutation({
    mutationFn: ({ visit, step }: { visit: StaffVisit; step: VisitStep }) =>
      advanceVisit(visit.id, step),
    onSuccess: (updated, { step }) => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["staff-visits"] });
      if (step === "start") {
        goTo(`#/kham-benh/ca/${updated.id}`);
        return;
      }
      setNotice(
        step === "check-in"
          ? `Đã ghi nhận đến khám: ${updated.patient?.full_name ?? "bệnh nhân"}`
          : `Đã đánh dấu vắng: ${updated.patient?.full_name ?? "bệnh nhân"}`,
      );
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(describeError(mutationError));
    },
  });

  const visits = visitsQuery.data ?? [];
  const inProgress = visits.find((v) => v.status === "in_progress") ?? null;
  const waiting = visits
    .filter((v) => v.status === "checked_in")
    .sort((a, b) => (a.queue_number ?? 9999) - (b.queue_number ?? 9999));
  const booked = visits.filter((v) => v.status === "booked");
  const finished = visits.filter(
    (v) => v.status === "completed" || v.status === "no_show" || v.status === "cancelled",
  );

  return (
    <DoctorLayout
      account={account}
      section="queue"
      title="Phòng khám bác sĩ"
      subtitle="Hàng đợi bệnh nhân và khám bệnh"
    >
      <main className="container layout layout--single">
        {inProgress ? (
          <section className="panel upcoming-highlight" aria-label="Ca đang khám">
            <div className="upcoming-highlight__content">
              <div>
                <p className="upcoming-highlight__label">
                  Đang khám {inProgress.queue_number ? `· STT #${inProgress.queue_number}` : ""}
                </p>
                <p className="upcoming-highlight__title">
                  {inProgress.patient?.full_name ?? "Bệnh nhân"} · {formatTime(inProgress.starts_at)}
                </p>
                {inProgress.reason ? (
                  <p className="upcoming-highlight__meta">Lý do: {inProgress.reason}</p>
                ) : null}
              </div>
            </div>
            <a className="button button--primary" href={`#/kham-benh/ca/${inProgress.id}`}>
              Tiếp tục khám
            </a>
          </section>
        ) : null}

        <section className="panel" aria-labelledby="doctor-queue-heading">
          <div className="panel__header panel__header--wrap">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <ClipboardListIcon />
              </span>
              <div>
                <h2 id="doctor-queue-heading">Hàng đợi trong ngày</h2>
                <p className="panel__subtitle">
                  Đang khám: {inProgress ? 1 : 0}/1 · Chờ khám: {waiting.length} · Chưa đến:{" "}
                  {booked.length} · Hoàn tất: {finished.length}
                </p>
              </div>
            </div>
            <div className="date-strip__nav">
              <input
                type="date"
                aria-label="Chọn ngày khám"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setNotice(null);
                  setError(null);
                }}
              />
              <button
                type="button"
                className="button button--ghost button--sm"
                onClick={() => {
                  void visitsQuery.refetch();
                }}
              >
                <RefreshIcon className="button__icon" />
                Làm mới
              </button>
            </div>
          </div>

          <VisitDayStrip
            days={daysQuery.data}
            selectedDate={date}
            today={today}
            onSelect={setDate}
          />

          {notice ? <StatusBanner message={notice} /> : null}
          {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

          {visitsQuery.isPending ? (
            <p className="loading" role="status">
              Đang tải hàng đợi…
            </p>
          ) : visitsQuery.error ? (
            <ErrorBanner
              message={describeError(visitsQuery.error).message}
              onRetry={() => {
                void visitsQuery.refetch();
              }}
            />
          ) : visits.length === 0 ? (
            <p className="empty__hint">Không có lịch khám nào trong ngày này.</p>
          ) : (
            <table className="table">
              <caption className="sr-only">Danh sách bệnh nhân trong ngày</caption>
              <thead>
                <tr>
                  <th scope="col">STT / Giờ</th>
                  <th scope="col">Bệnh nhân</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...waiting, ...(inProgress ? [inProgress] : []), ...booked, ...finished].map(
                  (visit) => (
                    <tr key={visit.id}>
                      <td>
                        {visit.queue_number ? (
                          <span className="badge badge--checked_in">STT #{visit.queue_number}</span>
                        ) : null}{" "}
                        <span className="cell-time">{formatTime(visit.starts_at)}</span>
                        {visit.booking_code ? (
                          <span className="cell-meta">
                            Mã <code className="booking-code">{visit.booking_code}</code>
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <span className="cell-strong">
                          {visit.patient?.full_name ?? "Bệnh nhân"}
                        </span>
                        {visit.reason ? (
                          <span className="cell-meta">Lý do: {visit.reason}</span>
                        ) : null}
                        {visit.patient?.allergies ? (
                          <span className="cell-meta allergy-warn">
                            Dị ứng: {visit.patient.allergies}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                      </td>
                      <td className="table__actions">
                        {visit.status === "checked_in" ? (
                          <button
                            type="button"
                            className="button button--primary button--sm"
                            disabled={stepMutation.isPending || inProgress !== null}
                            title={
                              inProgress !== null
                                ? "Hoàn tất ca đang khám trước khi gọi ca tiếp theo"
                                : undefined
                            }
                            onClick={() => {
                              stepMutation.mutate({ visit, step: "start" });
                            }}
                          >
                            Gọi vào khám
                          </button>
                        ) : null}
                        {visit.status === "in_progress" ? (
                          <a
                            className="button button--primary button--sm"
                            href={`#/kham-benh/ca/${visit.id}`}
                          >
                            Khám bệnh
                          </a>
                        ) : null}
                        {visit.status === "booked" && date === today ? (
                          <>
                            <button
                              type="button"
                              className="button button--ghost button--sm"
                              disabled={stepMutation.isPending}
                              onClick={() => {
                                stepMutation.mutate({ visit, step: "check-in" });
                              }}
                            >
                              Đã đến
                            </button>
                            <button
                              type="button"
                              className="button button--danger-ghost button--sm"
                              disabled={stepMutation.isPending}
                              onClick={() => {
                                stepMutation.mutate({ visit, step: "no-show" });
                              }}
                            >
                              Vắng
                            </button>
                          </>
                        ) : null}
                        {visit.status === "completed" ? (
                          <a
                            className="button button--ghost button--sm"
                            href={`#/kham-benh/ca/${visit.id}`}
                          >
                            Xem hồ sơ
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </DoctorLayout>
  );
}
