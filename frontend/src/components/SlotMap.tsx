import { useEffect, useState, type ReactNode } from "react";
import type { ErrorDescription } from "../api/client";
import { groupSlotsByPeriod, type SlotPeriodId } from "../slotPeriods";
import { formatDateTime, formatTime } from "../time";
import type { SlotMapEntry } from "../types";
import { ErrorBanner } from "./Banners";
import { CalendarIcon, MoonIcon, SunIcon, SunriseIcon, SunsetIcon } from "./Icons";

interface SlotMapProps {
  entries: SlotMapEntry[] | undefined;
  isLoading: boolean;
  error: ErrorDescription | null;
  selectedSlot: string | null;
  holdExpiresAt: string | null;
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

const STATE_LABELS: Record<SlotMapEntry["state"], string> = {
  available: "Còn trống",
  booked: "Đã có người đặt",
  held: "Đang có người giữ chỗ",
  time_off: "Bác sĩ nghỉ",
  past: "Đã qua giờ",
};

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const s = String(totalSec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

/** Cinema-style slot map showing every slot of a doctor's day and its live occupancy state. */
export function SlotMap({
  entries,
  isLoading,
  error,
  selectedSlot,
  holdExpiresAt,
  disabled,
  onSelect,
  onRetry,
}: SlotMapProps): ReactNode {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!holdExpiresAt) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [holdExpiresAt]);

  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải sơ đồ giờ khám…
      </p>
    );
  }
  if (error) {
    return <ErrorBanner message={error.message} traceId={error.traceId} onRetry={onRetry} />;
  }
  if (!entries || entries.length === 0) {
    return (
      <div className="empty">
        <span className="empty__icon" aria-hidden="true">
          <CalendarIcon />
        </span>
        <p className="empty__title">Bác sĩ không có lịch làm việc trong ngày này.</p>
        <p className="empty__hint">Hãy chọn ngày khác hoặc bác sĩ khác.</p>
      </div>
    );
  }

  const remainingMs = holdExpiresAt ? new Date(holdExpiresAt).getTime() - nowMs : 0;
  const availableCount = entries.filter(
    (entry) => entry.state === "available" || (entry.state === "held" && entry.held_by_me),
  ).length;
  const bookedCount = entries.filter((entry) => entry.state === "booked").length;

  return (
    <div className="slot-map">
      <div className="slot-legend" aria-label="Chú thích trạng thái giờ khám">
        <span className="slot-legend__item">
          <span className="slot-swatch slot-swatch--available" /> Trống ({availableCount})
        </span>
        <span className="slot-legend__item">
          <span className="slot-swatch slot-swatch--selected" /> Đang chọn
        </span>
        <span className="slot-legend__item">
          <span className="slot-swatch slot-swatch--booked" /> Đã đặt ({bookedCount})
        </span>
        <span className="slot-legend__item">
          <span className="slot-swatch slot-swatch--held" /> Đang giữ chỗ
        </span>
        <span className="slot-legend__item">
          <span className="slot-swatch slot-swatch--off" /> Nghỉ / Đã qua
        </span>
      </div>

      {selectedSlot && holdExpiresAt && remainingMs > 0 ? (
        <div className="hold-banner" aria-live="polite" data-testid="hold-banner">
          Đang giữ khung giờ <strong>{formatTime(selectedSlot)}</strong> cho bạn trong{" "}
          <strong>{formatCountdown(remainingMs)}</strong>
        </div>
      ) : null}

      <ul className="slot-groups" aria-label="Giờ khám trống">
        {groupSlotsByPeriod(entries).map((period) => {
          const openInPeriod = period.slots.filter(
            (slot) => slot.state === "available" || (slot.state === "held" && slot.held_by_me),
          ).length;
          return (
            <li key={period.id} className={`slot-group slot-group--${period.id}`}>
              <div className="slot-group__header">
                <span className="slot-group__icon" aria-hidden="true">
                  {PERIOD_ICONS[period.id]}
                </span>
                <h3 className="slot-group__title" id={`slot-period-${period.id}`}>
                  {period.label}
                </h3>
                <span className="slot-group__count">
                  {openInPeriod}/{period.slots.length} giờ trống
                </span>
              </div>
              <ul className="slot-grid" aria-labelledby={`slot-period-${period.id}`}>
                {period.slots.map((slot) => {
                  const isMine = slot.state === "held" && slot.held_by_me;
                  const selected = slot.starts_at === selectedSlot;
                  const selectable = slot.state === "available" || isMine;
                  const stateClass = selected
                    ? "slot--selected"
                    : isMine
                      ? "slot--mine"
                      : `slot--${slot.state}`;
                  return (
                    <li key={slot.starts_at}>
                      <button
                        type="button"
                        className={`slot ${stateClass}`}
                        aria-pressed={selected}
                        aria-label={
                          selectable
                            ? undefined
                            : `${formatTime(slot.starts_at)} · ${STATE_LABELS[slot.state]}`
                        }
                        title={`${formatDateTime(slot.starts_at)} — ${
                          isMine ? "Bạn đang giữ chỗ" : STATE_LABELS[slot.state]
                        }`}
                        disabled={disabled || !selectable}
                        onClick={() => {
                          if (selectable) onSelect(slot.starts_at);
                        }}
                      >
                        {formatTime(slot.starts_at)}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
