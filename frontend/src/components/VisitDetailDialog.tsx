import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { updateVisit } from "../api/clinic";
import { describeError, type ErrorDescription } from "../api/client";
import { fetchMyMedicalRecord } from "../api/medicalRecords";
import { downloadVisitIcs } from "../ics";
import { doctorLabel } from "../labels";
import { formatDate, formatDateTime } from "../time";
import type { Visit } from "../types";
import { ErrorBanner } from "./Banners";
import { StatusBadge } from "./StatusBadge";

interface VisitDetailDialogProps {
  visit: Visit;
  onUpdated: (updated: Visit) => void;
  onClose: () => void;
}

export function VisitDetailDialog({
  visit,
  onUpdated,
  onClose,
}: VisitDetailDialogProps): ReactNode {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState(visit.reason ?? "");
  const [error, setError] = useState<ErrorDescription | null>(null);
  const canEditReason = visit.status === "booked";
  const recordQuery = useQuery({
    queryKey: ["my-medical-record", visit.id],
    queryFn: () => fetchMyMedicalRecord(visit.id),
    enabled: visit.status === "completed",
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      updateVisit(visit.id, { reason: reason.trim() === "" ? null : reason.trim() }),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["visits"] });
      onUpdated(updated);
    },
    onError: (mutationError: unknown) => {
      setError(describeError(mutationError));
    },
  });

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
        className="dialog dialog--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="visit-detail-title"
      >
        <div className="dialog__title-row">
          <h2 id="visit-detail-title">Chi tiết lịch khám</h2>
          <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
        </div>

        <dl className="detail-grid">
          <div>
            <dt>Mã lịch khám</dt>
            <dd>
              <code className="booking-code">{visit.booking_code ?? "—"}</code>
            </dd>
          </div>
          <div>
            <dt>Thời gian khám</dt>
            <dd>{formatDateTime(visit.starts_at)}</dd>
          </div>
          <div>
            <dt>Bác sĩ</dt>
            <dd>{doctorLabel(visit.doctor)}</dd>
          </div>
          <div>
            <dt>Chuyên khoa &amp; Phòng</dt>
            <dd>
              {visit.doctor.specialty_name}
              {visit.doctor.room ? ` · ${visit.doctor.room}` : ""}
            </dd>
          </div>
          <div>
            <dt>Đặt lúc</dt>
            <dd>{formatDateTime(visit.created_at)}</dd>
          </div>
          {visit.checked_in_at ? (
            <div>
              <dt>Check-in lúc</dt>
              <dd>{formatDateTime(visit.checked_in_at)}</dd>
            </div>
          ) : null}
          {visit.completed_at ? (
            <div>
              <dt>Hoàn thành lúc</dt>
              <dd>{formatDateTime(visit.completed_at)}</dd>
            </div>
          ) : null}
          {visit.cancelled_at ? (
            <div>
              <dt>Đã huỷ lúc</dt>
              <dd>
                {formatDateTime(visit.cancelled_at)}
                {visit.cancel_reason ? ` — ${visit.cancel_reason}` : ""}
              </dd>
            </div>
          ) : null}
        </dl>

        {canEditReason ? (
          <form
            className="booking-form"
            onSubmit={(event) => {
              event.preventDefault();
              setError(null);
              saveMutation.mutate();
            }}
          >
            <label className="field">
              <span>Lý do khám / Ghi chú triệu chứng</span>
              <textarea
                rows={3}
                maxLength={500}
                placeholder="Nhập triệu chứng hoặc lý do khám"
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              />
            </label>
            {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
            <div className="dialog__actions">
              <button
                type="button"
                className="button button--ghost"
                onClick={() => {
                  downloadVisitIcs(visit);
                }}
              >
                Thêm vào lịch (.ics)
              </button>
              <button type="button" className="button button--ghost" onClick={onClose}>
                Đóng
              </button>
              <button
                type="submit"
                className="button button--primary"
                disabled={saveMutation.isPending}
              >
                {saveMutation.isPending ? "Đang lưu…" : "Lưu ghi chú"}
              </button>
            </div>
          </form>
        ) : (
          <>
            {visit.reason ? (
              <p className="detail-note">
                <strong>Lý do khám:</strong> {visit.reason}
              </p>
            ) : null}
            {recordQuery.data ? (
              <div className="detail-note">
                <strong>Kết quả khám:</strong>
                {recordQuery.data.diagnosis ? (
                  <div>Chẩn đoán: {recordQuery.data.diagnosis}</div>
                ) : null}
                {recordQuery.data.treatment_plan ? (
                  <div>Hướng điều trị: {recordQuery.data.treatment_plan}</div>
                ) : null}
                {recordQuery.data.follow_up_date ? (
                  <div>Hẹn tái khám: {formatDate(recordQuery.data.follow_up_date)}</div>
                ) : null}
              </div>
            ) : null}
            <div className="dialog__actions no-print">
              {visit.status === "completed" ? (
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => {
                    window.print();
                  }}
                >
                  In phiếu khám
                </button>
              ) : null}
              <button type="button" className="button button--ghost" onClick={onClose}>
                Đóng
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
