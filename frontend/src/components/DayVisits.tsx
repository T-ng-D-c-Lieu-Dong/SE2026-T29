import type { ReactNode } from "react";
import type { ErrorDescription } from "../api/client";
import type { VisitStep } from "../api/clinic";
import { doctorLabel, GENDER_LABELS } from "../labels";
import { ageOn, formatTime } from "../time";
import type { StaffVisit } from "../types";
import { ErrorBanner } from "./Banners";
import { InboxIcon } from "./Icons";
import { StatusBadge } from "./StatusBadge";

interface DayVisitsProps {
  view: "reception" | "doctor";
  visits: StaffVisit[] | undefined;
  isLoading: boolean;
  error: ErrorDescription | null;
  pendingId: string | null;
  /** False on a day still to come: nothing can be recorded on its visits yet. */
  canAct: boolean;
  onStep: (visit: StaffVisit, step: VisitStep) => void;
  /** The doctor writes, changes or reads a finished visit's prescription. */
  onPrescribe?: (visit: StaffVisit) => void;
  onRetry: () => void;
}

const PRESCRIBE_LABELS = {
  none: "Kê đơn",
  pending: "Sửa đơn",
  dispensed: "Xem đơn",
} as const;

/** The day's visits in time order, with the steps staff take on them. */
export function DayVisits({
  view,
  visits,
  isLoading,
  error,
  pendingId,
  canAct,
  onStep,
  onPrescribe,
  onRetry,
}: DayVisitsProps): ReactNode {
  // Reception checks patients in at the desk; a clinic without one lets the doctor do it.
  const arrivedLabel = view === "doctor" ? "Đã đến" : "Check-in";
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
        <p className="empty__title">Không có lịch khám nào trong ngày này.</p>
      </div>
    );
  }

  return (
    <div className="appointment-list">
      <table className="table">
        <caption className="sr-only">Lịch khám trong ngày</caption>
        <thead>
          <tr>
            <th scope="col">Giờ</th>
            <th scope="col">Bệnh nhân</th>
            <th scope="col">{view === "doctor" ? "Lý do khám" : "Bác sĩ"}</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">
              <span className="sr-only">Thao tác</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visits.map((visit) => {
            const patient = visit.patient;
            const busy = pendingId === visit.id;
            return (
              <tr key={visit.id} className={`appointment-row appointment-row--${visit.status}`}>
                <td data-label="Giờ">
                  {visit.queue_number ? (
                    <span className="badge badge--checked_in">STT #{visit.queue_number}</span>
                  ) : null}{" "}
                  <span className="cell-time">{formatTime(visit.starts_at)}</span>
                  {visit.booking_code ? (
                    <span className="cell-meta">
                      <code className="booking-code">{visit.booking_code}</code>
                    </span>
                  ) : null}
                </td>
                <td data-label="Bệnh nhân">
                  <span className="cell-strong">{patient?.full_name ?? "—"}</span>
                  {patient ? (
                    <span className="cell-meta">
                      {GENDER_LABELS[patient.gender]} · {ageOn(patient.date_of_birth)} tuổi
                      {patient.phone ? ` · ${patient.phone}` : ""}
                    </span>
                  ) : null}
                </td>
                <td data-label={view === "doctor" ? "Lý do khám" : "Bác sĩ"}>
                  {view === "doctor" ? (
                    <span className="cell-reason">{visit.reason ?? "Không ghi"}</span>
                  ) : (
                    <>
                      <span className="cell-strong">{doctorLabel(visit.doctor)}</span>
                      <span className="cell-meta">
                        {visit.doctor.specialty_name}
                        {visit.doctor.room ? ` · ${visit.doctor.room}` : ""}
                      </span>
                    </>
                  )}
                </td>
                <td data-label="Trạng thái">
                  <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                </td>
                <td className="table__actions">
                  {canAct && visit.status === "booked" ? (
                    <div className="row-actions">
                      <button
                        type="button"
                        className="button button--sm button--ghost"
                        disabled={busy}
                        aria-label={`${arrivedLabel} ${patient?.full_name ?? ""} lúc ${formatTime(visit.starts_at)}`}
                        onClick={() => {
                          onStep(visit, "check-in");
                        }}
                      >
                        {arrivedLabel}
                      </button>
                      <button
                        type="button"
                        className="button button--sm button--danger-ghost"
                        disabled={busy}
                        aria-label={`Đánh dấu vắng ${patient?.full_name ?? ""} lúc ${formatTime(visit.starts_at)}`}
                        onClick={() => {
                          onStep(visit, "no-show");
                        }}
                      >
                        Vắng
                      </button>
                    </div>
                  ) : null}
                  {canAct && view === "doctor" && visit.status === "checked_in" ? (
                    <button
                      type="button"
                      className="button button--sm button--ghost"
                      disabled={busy}
                      aria-label={`Bắt đầu khám ${patient?.full_name ?? ""}`}
                      onClick={() => {
                        onStep(visit, "start");
                      }}
                    >
                      Gọi khám
                    </button>
                  ) : null}
                  {canAct && view === "doctor" && visit.status === "in_progress" ? (
                    <button
                      type="button"
                      className="button button--sm button--ghost"
                      disabled={busy}
                      aria-label={`Đã khám xong ${patient?.full_name ?? ""}`}
                      onClick={() => {
                        onStep(visit, "complete");
                      }}
                    >
                      Đã khám
                    </button>
                  ) : null}
                  {view === "doctor" && onPrescribe && visit.status === "completed" ? (
                    <button
                      type="button"
                      className="button button--sm button--ghost"
                      aria-label={`${PRESCRIBE_LABELS[visit.prescription_status ?? "none"]} cho ${patient?.full_name ?? "bệnh nhân"}`}
                      onClick={() => {
                        onPrescribe(visit);
                      }}
                    >
                      {PRESCRIBE_LABELS[visit.prescription_status ?? "none"]}
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
