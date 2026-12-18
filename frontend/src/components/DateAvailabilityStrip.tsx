import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDoctorAvailableDays } from "../api/clinic";
import { addDays, todayInBookingZone, weekdayOf } from "../time";

const WEEKDAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const WINDOW_DAYS = 7;

interface DateAvailabilityStripProps {
  doctorId: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
}

function shortDateLabel(isoDate: string): string {
  const [, month, day] = isoDate.split("-");
  return `${day}/${month}`;
}

/** Seven-day strip showing how many free slots a doctor has on each day. */
export function DateAvailabilityStrip({
  doctorId,
  selectedDate,
  onSelectDate,
}: DateAvailabilityStripProps): ReactNode {
  const today = useMemo(() => todayInBookingZone(), []);
  const [windowStart, setWindowStart] = useState(today);
  const windowEnd = useMemo(() => addDays(windowStart, WINDOW_DAYS - 1), [windowStart]);

  const daysQuery = useQuery({
    queryKey: ["doctor-available-days", doctorId, windowStart, windowEnd],
    queryFn: () => fetchDoctorAvailableDays(doctorId, windowStart, windowEnd),
  });

  const canGoPrev = windowStart > today;

  return (
    <div className="date-strip" aria-label="Chọn nhanh ngày có lịch trống">
      <div className="date-strip__header">
        <span className="date-strip__title">Lịch trống 7 ngày</span>
        <div className="date-strip__nav">
          <button
            type="button"
            className="button button--ghost button--sm"
            disabled={!canGoPrev}
            onClick={() => {
              const prev = addDays(windowStart, -WINDOW_DAYS);
              setWindowStart(prev < today ? today : prev);
            }}
          >
            Tuần trước
          </button>
          <button
            type="button"
            className="button button--ghost button--sm"
            onClick={() => {
              setWindowStart(addDays(windowStart, WINDOW_DAYS));
            }}
          >
            Tuần sau
          </button>
        </div>
      </div>

      {daysQuery.isPending ? (
        <p className="loading" role="status">
          Đang kiểm tra ngày trống…
        </p>
      ) : daysQuery.data ? (
        <div className="date-strip__grid">
          {daysQuery.data.map((day) => {
            const weekday = WEEKDAY_SHORT[weekdayOf(day.date)] ?? "";
            const isSelected = day.date === selectedDate;
            const hasSlots = day.available_slots > 0;
            return (
              <button
                key={day.date}
                type="button"
                className={`date-chip${isSelected ? " date-chip--selected" : ""}${!hasSlots ? " date-chip--empty" : ""}`}
                aria-pressed={isSelected}
                onClick={() => {
                  onSelectDate(day.date);
                }}
              >
                <span className="date-chip__weekday">{weekday}</span>
                <span className="date-chip__date">{shortDateLabel(day.date)}</span>
                <span className="date-chip__count">
                  {hasSlots ? `${day.available_slots} giờ` : "Hết chỗ"}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
