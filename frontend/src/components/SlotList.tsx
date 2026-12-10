import type { ReactNode } from "react";
import type { Slot } from "../types";
import { formatDateTime, formatTime } from "../time";
import type { ErrorDescription } from "../api/client";
import { groupSlotsByPeriod, type SlotPeriodId } from "../slotPeriods";
import { ErrorBanner } from "./Banners";
import { CalendarIcon, MoonIcon, SunIcon, SunriseIcon, SunsetIcon } from "./Icons";

interface SlotListProps {
  slots: Slot[] | undefined;
  isLoading: boolean;
  error: ErrorDescription | null;
  selectedSlot: string | null;
  disabled: boolean;
  onSelect: (startsAt: string) => void;
  onRetry: () => void;
}

const PERIOD_ICONS: Record<SlotPeriodId, ReactNode> = {
  dawn: <MoonIcon />,
  morning: <SunriseIcon />,
  afternoon: <SunIcon />,
  evening: <SunsetIcon />,
};

export function SlotList({
  slots,
  isLoading,
  error,
  selectedSlot,
  disabled,
  onSelect,
  onRetry,
}: SlotListProps): ReactNode {
  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải giờ khám…
      </p>
    );
  }

  if (error) {
    return <ErrorBanner message={error.message} traceId={error.traceId} onRetry={onRetry} />;
  }

  if (!slots || slots.length === 0) {
    return (
      <div className="empty">
        <span className="empty__icon" aria-hidden="true">
          <CalendarIcon />
        </span>
        <p className="empty__title">Bác sĩ không còn giờ trống trong ngày này.</p>
        <p className="empty__hint">Hãy chọn ngày khác hoặc bác sĩ khác.</p>
      </div>
    );
  }

  return (
    <ul className="slot-groups" aria-label="Giờ khám trống">
      {groupSlotsByPeriod(slots).map((period) => (
        <li key={period.id} className={`slot-group slot-group--${period.id}`}>
          <div className="slot-group__header">
            <span className="slot-group__icon" aria-hidden="true">
              {PERIOD_ICONS[period.id]}
            </span>
            <h3 className="slot-group__title" id={`slot-period-${period.id}`}>
              {period.label}
            </h3>
            <span className="slot-group__count">{period.slots.length} giờ trống</span>
          </div>
          <ul className="slot-grid" aria-labelledby={`slot-period-${period.id}`}>
            {period.slots.map((slot) => {
              const selected = slot.starts_at === selectedSlot;
              return (
                <li key={slot.starts_at}>
                  <button
                    type="button"
                    className="slot"
                    aria-pressed={selected}
                    title={formatDateTime(slot.starts_at)}
                    disabled={disabled}
                    onClick={() => {
                      onSelect(slot.starts_at);
                    }}
                  >
                    {formatTime(slot.starts_at)}
                  </button>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}
