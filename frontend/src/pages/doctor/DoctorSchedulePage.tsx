import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeError, type ErrorDescription } from "../../api/client";
import {
  createDoctorTimeOff,
  deleteDoctorTimeOff,
  fetchDoctorSchedule,
} from "../../api/doctor";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { WEEKDAY_LABELS } from "../../labels";
import { clinicLocalToIso, formatDateTime, todayInBookingZone } from "../../time";
import type { Account } from "../../types";
import { DoctorLayout } from "./DoctorLayout";

export function DoctorSchedulePage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [startLocal, setStartLocal] = useState(() => `${todayInBookingZone()}T08:00`);
  const [endLocal, setEndLocal] = useState(() => `${todayInBookingZone()}T17:00`);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);

  const scheduleQuery = useQuery({
    queryKey: ["doctor-schedule"],
    queryFn: fetchDoctorSchedule,
  });

  const addMutation = useMutation({
    mutationFn: () =>
      createDoctorTimeOff({
        starts_at: clinicLocalToIso(startLocal),
        ends_at: clinicLocalToIso(endLocal),
        reason: reason.trim() || null,
      }),
    onSuccess: (created) => {
      setError(null);
      setReason("");
      setNotice(
        created.cancelled_visits > 0
          ? `Đã đăng ký nghỉ phép (${created.cancelled_visits} lịch hẹn trùng giờ đã được huỷ và thông báo bệnh nhân).`
          : "Đã đăng ký ngày nghỉ phép.",
      );
      void queryClient.invalidateQueries({ queryKey: ["doctor-schedule"] });
    },
    onError: (err: unknown) => {
      setNotice(null);
      setError(describeError(err));
    },
  });

  const removeMutation = useMutation({
    mutationFn: deleteDoctorTimeOff,
    onSuccess: () => {
      setError(null);
      setNotice("Đã xoá lịch nghỉ.");
      void queryClient.invalidateQueries({ queryKey: ["doctor-schedule"] });
    },
    onError: (err: unknown) => {
      setNotice(null);
      setError(describeError(err));
    },
  });

  const doctor = scheduleQuery.data?.doctor;
  const timeOff = scheduleQuery.data?.time_off ?? [];

  return (
    <DoctorLayout
      account={account}
      section="schedule"
      title="Lịch làm việc & Nghỉ phép"
      subtitle="Xem khung giờ khám hàng tuần và tự đăng ký lịch nghỉ"
    >
      <main className="container layout">
        <section className="panel" aria-labelledby="weekly-hours-heading">
          <h2 id="weekly-hours-heading">Lịch làm việc hàng tuần</h2>
          {scheduleQuery.isPending ? (
            <p className="loading" role="status">
              Đang tải lịch làm việc…
            </p>
          ) : scheduleQuery.error ? (
            <ErrorBanner message={describeError(scheduleQuery.error).message} />
          ) : doctor ? (
            <>
              <p className="panel__subtitle">
                Phòng: <strong>{doctor.room ?? "Chưa phân phòng"}</strong> · Thời lượng mỗi lượt:{" "}
                <strong>{doctor.slot_minutes} phút</strong>
              </p>
              {doctor.working_hours.length === 0 ? (
                <p className="empty__hint">Chưa có khung giờ làm việc nào được cấu hình.</p>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Thứ</th>
                      <th scope="col">Khung giờ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doctor.working_hours.map((block, idx) => (
                      <tr key={`${block.weekday}-${block.start}-${idx}`}>
                        <td>{WEEKDAY_LABELS[block.weekday] ?? `Thứ ${block.weekday + 2}`}</td>
                        <td>
                          <strong>
                            {block.start} – {block.end}
                          </strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          ) : null}
        </section>

        <section className="panel" aria-labelledby="timeoff-heading">
          <h2 id="timeoff-heading">Đăng ký nghỉ phép</h2>
          <p className="panel__subtitle">
            Các lịch hẹn đang ở trạng thái Đã đặt trùng khung nghỉ sẽ được tự động huỷ và thông báo
            tới bệnh nhân.
          </p>

          <form
            className="booking-form"
            onSubmit={(event) => {
              event.preventDefault();
              addMutation.mutate();
            }}
          >
            <div className="field-row">
              <label className="field">
                <span>Bắt đầu</span>
                <input
                  type="datetime-local"
                  required
                  value={startLocal}
                  onChange={(e) => {
                    setStartLocal(e.target.value);
                  }}
                />
              </label>
              <label className="field">
                <span>Kết thúc</span>
                <input
                  type="datetime-local"
                  required
                  value={endLocal}
                  onChange={(e) => {
                    setEndLocal(e.target.value);
                  }}
                />
              </label>
            </div>
            <label className="field">
              <span>Lý do nghỉ (hiển thị cho bệnh nhân nếu có lịch bị huỷ)</span>
              <input
                type="text"
                maxLength={200}
                placeholder="Ví dụ: Hội thảo chuyên môn"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                }}
              />
            </label>
            <button
              type="submit"
              className="button button--primary"
              disabled={addMutation.isPending}
            >
              {addMutation.isPending ? "Đang lưu…" : "Đăng ký lịch nghỉ"}
            </button>
          </form>

          {notice ? <StatusBanner message={notice} /> : null}
          {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

          <h3 className="section-subheading">Ngày nghỉ sắp tới ({timeOff.length})</h3>
          {timeOff.length === 0 ? (
            <p className="empty__hint">Không có ngày nghỉ nào sắp tới.</p>
          ) : (
            <ul className="history-list">
              {timeOff.map((entry) => (
                <li key={entry.id} className="history-item">
                  <div className="history-item__head">
                    <strong>
                      {formatDateTime(entry.starts_at)} → {formatDateTime(entry.ends_at)}
                    </strong>
                    <button
                      type="button"
                      className="button button--danger-ghost button--sm"
                      disabled={removeMutation.isPending}
                      onClick={() => {
                        removeMutation.mutate(entry.id);
                      }}
                    >
                      Xoá
                    </button>
                  </div>
                  {entry.reason ? <p className="cell-meta">Lý do: {entry.reason}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </DoctorLayout>
  );
}
