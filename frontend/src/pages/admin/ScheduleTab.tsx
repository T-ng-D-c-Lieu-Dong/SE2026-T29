import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addTimeOff, fetchTimeOff, removeTimeOff, saveWorkingHours } from "../../api/clinic";
import { describeError } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ClockIcon, CalendarIcon } from "../../components/Icons";
import { doctorLabel, WEEKDAY_LABELS } from "../../labels";
import { clinicLocalToIso, formatDateTime } from "../../time";
import type { Doctor, WorkingHoursBlock } from "../../types";

/** One doctor's weekly hours and time off, picked from the doctor list. */
export function ScheduleTab({ doctors }: { doctors: Doctor[] }): ReactNode {
  const [picked, setPicked] = useState("");
  const doctor = doctors.find((entry) => entry.id === picked) ?? doctors[0];

  if (!doctor) {
    return (
      <section className="panel">
        <p className="empty__title">Chưa có bác sĩ nào. Thêm bác sĩ ở mục Bác sĩ trước.</p>
      </section>
    );
  }

  return (
    <div className="admin-stack">
      <div className="filter-bar">
        <label className="field">
          <span>Bác sĩ</span>
          <select
            value={doctor.id}
            onChange={(event) => {
              setPicked(event.target.value);
            }}
          >
            {doctors.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {doctorLabel(entry)} · {entry.specialty.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="admin-columns admin-columns--even">
        {/* Keyed by doctor, so switching doctors starts from that doctor's hours. */}
        <WorkingHoursPanel key={`hours-${doctor.id}`} doctor={doctor} />
        <TimeOffPanel key={`off-${doctor.id}`} doctor={doctor} />
      </div>
    </div>
  );
}

/** A time input cannot show "24:00", the end of the day: it shows 00:00, which cannot end a
 * block otherwise (the end comes after the start), so it goes back to "24:00" on saving. */
function endForInput(end: string): string {
  return end === "24:00" ? "00:00" : end;
}

function endFromInput(end: string): string {
  return end === "00:00" ? "24:00" : end;
}

function byStart(left: WorkingHoursBlock, right: WorkingHoursBlock): number {
  return left.weekday - right.weekday || left.start.localeCompare(right.start);
}

/** A new block for a day: the morning, or the afternoon when the day already has a block. */
function nextBlock(weekday: number, existing: WorkingHoursBlock[]): WorkingHoursBlock {
  return existing.length === 0
    ? { weekday, start: "07:30", end: "11:30" }
    : { weekday, start: "13:30", end: "16:30" };
}

function WorkingHoursPanel({ doctor }: { doctor: Doctor }): ReactNode {
  const queryClient = useQueryClient();
  const [blocks, setBlocks] = useState<WorkingHoursBlock[]>(() =>
    [...doctor.working_hours].sort(byStart),
  );
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () =>
      saveWorkingHours(
        doctor.id,
        blocks.map((block) => ({ ...block, end: endFromInput(block.end) })).sort(byStart),
      ),
    onSuccess: (saved) => {
      setNotice(`Đã lưu giờ làm của ${doctorLabel(saved)}.`);
      void queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
    },
    onError: () => {
      setNotice(null);
    },
  });

  function update(index: number, change: Partial<WorkingHoursBlock>): void {
    setBlocks((current) =>
      current.map((block, position) => (position === index ? { ...block, ...change } : block)),
    );
  }

  return (
    <section className="panel" aria-labelledby="working-hours-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <ClockIcon />
          </span>
          <div>
            <h2 id="working-hours-heading">Giờ làm trong tuần</h2>
            <p className="panel__subtitle">
              Lịch đã đặt giữ nguyên giờ; muốn huỷ thì thêm ngày nghỉ
            </p>
          </div>
        </div>
      </div>

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        <ul className="week-hours">
          {WEEKDAY_LABELS.map((label, weekday) => {
            const day = blocks
              .map((block, index) => ({ block, index }))
              .filter((entry) => entry.block.weekday === weekday);
            return (
              <li key={label} className="week-hours__day">
                <span className="week-hours__label">{label}</span>
                <div className="week-hours__blocks">
                  {day.length === 0 ? <span className="week-hours__off">Nghỉ</span> : null}
                  {day.map(({ block, index }, order) => (
                    <div key={index} className="week-hours__block">
                      <input
                        type="time"
                        required
                        aria-label={`${label} ca ${order + 1} bắt đầu`}
                        value={block.start}
                        onChange={(event) => {
                          update(index, { start: event.target.value });
                        }}
                      />
                      <span aria-hidden="true">–</span>
                      <input
                        type="time"
                        required
                        aria-label={`${label} ca ${order + 1} kết thúc`}
                        value={endForInput(block.end)}
                        onChange={(event) => {
                          update(index, { end: event.target.value });
                        }}
                      />
                      <button
                        type="button"
                        className="button button--ghost button--sm"
                        aria-label={`Bỏ ${label} ca ${order + 1}`}
                        onClick={() => {
                          setBlocks((current) =>
                            current.filter((_, position) => position !== index),
                          );
                        }}
                      >
                        Bỏ
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  aria-label={`Thêm ca ${label}`}
                  onClick={() => {
                    setBlocks((current) => [
                      ...current,
                      nextBlock(
                        weekday,
                        day.map((entry) => entry.block),
                      ),
                    ]);
                  }}
                >
                  + Ca
                </button>
              </li>
            );
          })}
        </ul>
        {mutation.isError ? <ErrorBanner {...describeError(mutation.error)} /> : null}
        {notice ? <StatusBanner message={notice} /> : null}
        <button type="submit" className="button button--primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Đang lưu…" : "Lưu giờ làm"}
        </button>
      </form>
    </section>
  );
}

function TimeOffPanel({ doctor }: { doctor: Doctor }): ReactNode {
  const queryClient = useQueryClient();
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const timeOffQuery = useQuery({
    queryKey: ["time-off", doctor.id],
    queryFn: () => fetchTimeOff(doctor.id),
  });
  const addMutation = useMutation({
    mutationFn: () =>
      addTimeOff(doctor.id, {
        starts_at: clinicLocalToIso(startsAt),
        ends_at: clinicLocalToIso(endsAt),
        reason: reason.trim() === "" ? null : reason.trim(),
      }),
    onSuccess: (created) => {
      setNotice(
        created.cancelled_visits > 0
          ? `Đã thêm ngày nghỉ. ${created.cancelled_visits} lịch khám bị huỷ.`
          : "Đã thêm ngày nghỉ. Không có lịch khám nào bị huỷ.",
      );
      setStartsAt("");
      setEndsAt("");
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["time-off", doctor.id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-visits"] });
    },
    onError: () => {
      setNotice(null);
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => removeTimeOff(id),
    onSuccess: () => {
      setNotice("Đã xoá ngày nghỉ.");
      void queryClient.invalidateQueries({ queryKey: ["time-off", doctor.id] });
    },
  });
  const entries = timeOffQuery.data ?? [];
  const failure = addMutation.isError
    ? addMutation.error
    : removeMutation.isError
      ? removeMutation.error
      : null;

  return (
    <section className="panel" aria-labelledby="time-off-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <CalendarIcon />
          </span>
          <div>
            <h2 id="time-off-heading">Ngày nghỉ</h2>
            <p className="panel__subtitle">
              Lịch đã đặt trong thời gian nghỉ bị huỷ, bệnh nhân thấy lý do
            </p>
          </div>
        </div>
      </div>

      {timeOffQuery.isPending ? (
        <p className="loading" role="status">
          Đang tải ngày nghỉ…
        </p>
      ) : entries.length === 0 ? (
        <p className="panel__subtitle">Không có ngày nghỉ sắp tới.</p>
      ) : (
        <ul className="time-off-list">
          {entries.map((entry) => {
            const span = `${formatDateTime(entry.starts_at)} – ${formatDateTime(entry.ends_at)}`;
            return (
              <li key={entry.id}>
                <div>
                  <span className="cell-strong">{span}</span>
                  {entry.reason ? <span className="cell-meta">{entry.reason}</span> : null}
                </div>
                <button
                  type="button"
                  className="button button--danger-ghost button--sm"
                  aria-label={`Xoá ngày nghỉ ${span}`}
                  disabled={removeMutation.isPending}
                  onClick={() => {
                    addMutation.reset();
                    removeMutation.mutate(entry.id);
                  }}
                >
                  Xoá
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          removeMutation.reset();
          addMutation.mutate();
        }}
      >
        <div className="field-row">
          <label className="field">
            <span>Nghỉ từ</span>
            <input
              type="datetime-local"
              required
              value={startsAt}
              onChange={(event) => {
                setStartsAt(event.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Đến</span>
            <input
              type="datetime-local"
              required
              min={startsAt || undefined}
              value={endsAt}
              onChange={(event) => {
                setEndsAt(event.target.value);
              }}
            />
          </label>
        </div>
        <label className="field">
          <span>Lý do (không bắt buộc)</span>
          <input
            maxLength={200}
            placeholder="Ví dụ: Nghỉ phép"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
        </label>
        {failure ? <ErrorBanner {...describeError(failure)} /> : null}
        {notice ? <StatusBanner message={notice} /> : null}
        <button type="submit" className="button button--primary" disabled={addMutation.isPending}>
          {addMutation.isPending ? "Đang thêm…" : "Thêm ngày nghỉ"}
        </button>
      </form>
    </section>
  );
}
