import type { ReactNode } from "react";
import { formatDate, formatTime } from "../time";
import { ArrowRightIcon, CalendarCheckIcon, CalendarIcon, UserIcon } from "./Icons";

interface BookingFormProps {
  selectedSlot: string | null;
  customerName: string;
  isPending: boolean;
  onNameChange: (value: string) => void;
  onSubmit: () => void;
}

export function BookingForm({
  selectedSlot,
  customerName,
  isPending,
  onNameChange,
  onSubmit,
}: BookingFormProps): ReactNode {
  const canSubmit = selectedSlot !== null && customerName.trim().length > 0 && !isPending;

  return (
    <form
      className="booking-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) {
          onSubmit();
        }
      }}
    >
      <div
        className={`slot-summary ${selectedSlot ? "slot-summary--active" : "slot-summary--empty"}`}
      >
        <span className="slot-summary__icon" aria-hidden="true">
          {selectedSlot ? <CalendarCheckIcon /> : <CalendarIcon />}
        </span>
        <div>
          <p className="slot-summary__label">Slot đã chọn</p>
          <p className="slot-summary__value">
            {selectedSlot
              ? `${formatTime(selectedSlot)} · ${formatDate(selectedSlot)}`
              : "Chưa chọn slot nào"}
          </p>
        </div>
      </div>
      <label className="field">
        <span>Tên khách hàng</span>
        <span className="input-with-icon">
          <span className="input-with-icon__icon" aria-hidden="true">
            <UserIcon />
          </span>
          <input
            type="text"
            name="customer_name"
            value={customerName}
            maxLength={100}
            required
            autoComplete="name"
            placeholder="Ví dụ: Nguyễn An"
            onChange={(event) => {
              onNameChange(event.target.value);
            }}
          />
        </span>
      </label>
      <button type="submit" className="button button--primary" disabled={!canSubmit}>
        {isPending ? "Đang đặt…" : "Đặt lịch"}
        {isPending ? null : <ArrowRightIcon className="button__icon" />}
      </button>
    </form>
  );
}
