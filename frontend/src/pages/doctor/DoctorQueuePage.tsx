import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { advanceVisit, fetchStaffVisits, fetchVisitDays, type VisitStep } from "../../api/clinic";
import { describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ClipboardListIcon, RefreshIcon } from "../../components/Icons";
import { StatusBadge } from "../../components/StatusBadge";
import { VisitDayStrip } from "../../components/VisitDayStrip";
import { goTo } from "../../hashRoute";
import { GENDER_LABELS, PRESCRIPTION_STATUS_LABELS, searchKey } from "../../labels";
import { ageOn, formatTime, todayInBookingZone } from "../../time";
import type { Account, StaffVisit } from "../../types";
import { DoctorLayout } from "./DoctorLayout";

type QueueTab = "all" | "waiting" | "booked" | "done";

const QUEUE_TABS: { id: QueueTab; label: string }[] = [
  { id: "all", label: "Tất cả" },
  { id: "waiting", label: "Đang chờ" },
  { id: "booked", label: "Chưa đến" },
  { id: "done", label: "Đã khám / Kết thúc" },
];

function waitedMinutes(checkedInAt: string | null): number | null {
  if (!checkedInAt) return null;
  const diff = Math.floor((Date.now() - new Date(checkedInAt).getTime()) / 60_000);
  return diff >= 0 ? diff : 0;
}

export function DoctorQueuePage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => todayInBookingZone());
  const [tab, setTab] = useState<QueueTab>("all");
  const [search, setSearch] = useState("");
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

  const visits = useMemo(() => visitsQuery.data ?? [], [visitsQuery.data]);
  const inProgress = visits.find((v) => v.status === "in_progress") ?? null;
  const waiting = useMemo(
    () =>
      visits
        .filter((v) => v.status === "checked_in")
        .sort((a, b) => (a.queue_number ?? 9999) - (b.queue_number ?? 9999)),
    [visits],
  );
  const booked = visits.filter((v) => v.status === "booked");
  const finished = visits.filter(
    (v) => v.status === "completed" || v.status === "no_show" || v.status === "cancelled",
  );
  const nextWaiting = waiting[0] ?? null;

  const filteredVisits = useMemo(() => {
    const ordered = [...(inProgress ? [inProgress] : []), ...waiting, ...booked, ...finished];
    const byTab = ordered.filter((v) => {
      if (tab === "waiting") return v.status === "checked_in" || v.status === "in_progress";
      if (tab === "booked") return v.status === "booked";
      if (tab === "done") {
        return v.status === "completed" || v.status === "no_show" || v.status === "cancelled";
      }
      return true;
    });
    const needle = searchKey(search.trim());
    if (!needle) return byTab;
    return byTab.filter((v) => {
      const hay = searchKey(
        `${v.patient?.full_name ?? ""} ${v.booking_code ?? ""} ${v.reason ?? ""}`,
      );
      return hay.includes(needle);
    });
  }, [inProgress, waiting, booked, finished, tab, search]);

  return (
    <DoctorLayout
      account={account}
      section="queue"
      title="Phòng khám bác sĩ"
      subtitle="Hàng đợi bệnh nhân và khám bệnh"
    >
      <main className="container layout layout--single">
        <div className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-card__label">Đang khám</span>
            <strong className="kpi-card__value">{inProgress ? "1/1" : "0/1"}</strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Đang chờ khám</span>
            <strong className="kpi-card__value">{waiting.length}</strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Chưa đến</span>
            <strong className="kpi-card__value">{booked.length}</strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Đã hoàn tất</span>
            <strong className="kpi-card__value">
              {visits.filter((v) => v.status === "completed").length}
            </strong>
          </div>
        </div>

        {inProgress ? (
          <section className="panel upcoming-highlight" aria-label="Ca đang khám">
            <div className="upcoming-highlight__content">
              <div>
                <p className="upcoming-highlight__label">
                  Đang khám {inProgress.queue_number ? `· STT #${inProgress.queue_number}` : ""}
                </p>
                <p className="upcoming-highlight__title">
                  {inProgress.patient?.full_name ?? "Bệnh nhân"} ·{" "}
                  {formatTime(inProgress.starts_at)}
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
        ) : nextWaiting ? (
          <section className="panel upcoming-highlight" aria-label="Bệnh nhân tiếp theo">
            <div className="upcoming-highlight__content">
              <div>
                <p className="upcoming-highlight__label">
                  Bệnh nhân tiếp theo · STT #{nextWaiting.queue_number ?? "—"}
                </p>
                <p className="upcoming-highlight__title">
                  {nextWaiting.patient?.full_name ?? "Bệnh nhân"} ·{" "}
                  {formatTime(nextWaiting.starts_at)}
                </p>
                {nextWaiting.reason ? (
                  <p className="upcoming-highlight__meta">Lý do: {nextWaiting.reason}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              className="button button--primary"
              disabled={stepMutation.isPending}
              onClick={() => {
                stepMutation.mutate({ visit: nextWaiting, step: "start" });
              }}
            >
              Gọi bệnh nhân tiếp theo
            </button>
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
                  Tổng {visits.length} lịch · {waiting.length} đang chờ · Tự làm mới mỗi 10 giây
                </p>
              </div>
            </div>
            <div className="date-strip__nav">
              <input
                type="date"
                aria-label="Ngày"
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

          <VisitDayStrip days={daysQuery.data} selected={date} today={today} onSelect={setDate} />

          {date > today ? (
            <p className="form-note">Ngày chưa tới: chỉ xem lịch, chưa ghi nhận đến khám được.</p>
          ) : null}

          <div className="visits-toolbar">
            <div className="filter-tabs" role="tablist" aria-label="Lọc hàng đợi">
              {QUEUE_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={`filter-tab${tab === item.id ? " filter-tab--active" : ""}`}
                  onClick={() => {
                    setTab(item.id);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="search-inline">
              <span className="sr-only">Tìm bệnh nhân hoặc mã lịch</span>
              <input
                type="search"
                placeholder="Tìm tên, mã lịch, triệu chứng…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
              />
            </label>
          </div>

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
          ) : filteredVisits.length === 0 ? (
            <p className="empty__hint">Không có lịch khám phù hợp trong ngày này.</p>
          ) : (
            <table className="table">
              <caption className="sr-only">Danh sách bệnh nhân trong ngày</caption>
              <thead>
                <tr>
                  <th scope="col">STT / Giờ</th>
                  <th scope="col">Bệnh nhân &amp; Lý do</th>
                  <th scope="col">Trạng thái &amp; Chờ</th>
                  <th scope="col">
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredVisits.map((visit) => {
                  const waited =
                    visit.status === "checked_in" ? waitedMinutes(visit.checked_in_at) : null;
                  return (
                    <tr key={visit.id}>
                      <td>
                        {visit.queue_number ? (
                          <span className="badge badge--checked_in">STT #{visit.queue_number}</span>
                        ) : null}{" "}
                        <span className="cell-time">{formatTime(visit.starts_at)}</span>
                        <span className="cell-meta">
                          {visit.booking_source === "walk_in" ? "Tại quầy" : "Online"}
                          {visit.booking_code ? (
                            <>
                              {" "}
                              · <code className="booking-code">{visit.booking_code}</code>
                            </>
                          ) : null}
                        </span>
                      </td>
                      <td>
                        <span className="cell-strong">
                          {visit.patient?.full_name ?? "Bệnh nhân"}
                        </span>
                        {visit.patient ? (
                          <span className="cell-meta">
                            {ageOn(visit.patient.date_of_birth)} tuổi ·{" "}
                            {GENDER_LABELS[visit.patient.gender]}
                          </span>
                        ) : null}
                        {visit.reason ? (
                          <span className="cell-meta">Lý do: {visit.reason}</span>
                        ) : null}
                        {visit.patient?.allergies ? (
                          <span className="cell-meta allergy-warn">
                            Dị ứng: {visit.patient.allergies}
                          </span>
                        ) : null}
                        {visit.patient?.chronic_conditions ? (
                          <span className="cell-meta">
                            Bệnh nền: {visit.patient.chronic_conditions}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                        {waited !== null ? (
                          <span className="cell-meta">Đã chờ {waited} phút</span>
                        ) : null}
                        {visit.prescription_status ? (
                          <span className="cell-meta">
                            Đơn thuốc: {PRESCRIPTION_STATUS_LABELS[visit.prescription_status]}
                          </span>
                        ) : null}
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
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </DoctorLayout>
  );
}
