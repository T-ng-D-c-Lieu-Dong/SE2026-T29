import { useState, type ReactNode } from "react";
import { WEEKDAY_LABELS } from "../labels";
import { addDays, weekdayOf } from "../time";
import type { VisitDay } from "../types";

/** How many days show before "Xem thêm". */
const SHOWN_DAYS = 10;

interface VisitDayStripProps {
  days: VisitDay[] | undefined;
  /** Today's date in the clinic's timezone, YYYY-MM-DD. */
  today: string;
  /** The day the list below shows. */
  selected: string;
  onSelect: (date: string) => void;
}

/** The days from today that have visits, with how many each has; picking one opens its list. */
export function VisitDayStrip({ days, today, selected, onSelect }: VisitDayStripProps): ReactNode {
  const [expanded, setExpanded] = useState(false);
  if (days === undefined) {
    return null;
  }
  const shown = expanded ? days : days.slice(0, SHOWN_DAYS);
  const hidden = days.length - shown.length;

  return (
    <div className="day-strip">
      <span className="day-strip__label" id="day-strip-label">
        Ngày có lịch
      </span>
      {days.length === 0 ? (
        <p className="day-strip__empty">Chưa có lịch nào từ hôm nay trở đi.</p>
      ) : (
        <ul className="day-strip__list" aria-labelledby="day-strip-label">
          {shown.map((day) => {
            const label = dayLabel(day.date, today);
            return (
              <li key={day.date}>
                <button
                  type="button"
                  className="day-chip"
                  aria-pressed={day.date === selected}
                  aria-label={`${label}: ${day.visits} lịch`}
                  onClick={() => {
                    onSelect(day.date);
                  }}
                >
                  <span className="day-chip__day">{label}</span>
                  <span className="day-chip__count">{day.visits} lịch</span>
                </button>
              </li>
            );
          })}
          {days.length > SHOWN_DAYS ? (
            <li>
              <button
                type="button"
                className="button button--ghost button--sm day-strip__more"
                onClick={() => {
                  setExpanded(!expanded);
                }}
              >
                {expanded ? "Thu gọn" : `Xem thêm ${hidden} ngày`}
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}

/** "Hôm nay", "Ngày mai", or the weekday and date, with the year only when it is not this one. */
function dayLabel(date: string, today: string): string {
  if (date === today) {
    return "Hôm nay";
  }
  if (date === addDays(today, 1)) {
    return "Ngày mai";
  }
  const [year, month, day] = date.split("-");
  const sameYear = year === today.slice(0, 4);
  return `${WEEKDAY_LABELS[weekdayOf(date)]} ${day}/${month}${sameYear ? "" : `/${year}`}`;
}
