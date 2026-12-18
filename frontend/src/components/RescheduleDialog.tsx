import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchDoctorSlots, updateVisit } from "../api/clinic";
import { describeError, type ErrorDescription } from "../api/client";
import { doctorLabel } from "../labels";
import { dateInBookingZone, formatDateTime, todayInBookingZone } from "../time";
import type { Visit } from "../types";
import { ErrorBanner } from "./Banners";
import { DateAvailabilityStrip } from "./DateAvailabilityStrip";
import { SlotList } from "./SlotList";

interface RescheduleDialogProps {
  visit: Visit;
  onSuccess: (updated: Visit) => void;
  onClose: () => void;
}

export function RescheduleDialog({ visit, onSuccess, onClose }: RescheduleDialogProps): ReactNode {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => {
    const visitDay = dateInBookingZone(new Date(visit.starts_at));
    const today = todayInBookingZone();
    return visitDay >= today ? visitDay : today;
  });
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);

  const slotsQuery = useQuery({
    queryKey: ["doctor-slots", visit.doctor.id, date],
    queryFn: () => fetchDoctorSlots(visit.doctor.id, date),
  });

  const rescheduleMutation = useMutation({
    mutationFn: (startsAt: string) => updateVisit(visit.id, { starts_at: startsAt }),
    onSuccess: (updated) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["visits"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-available-days"] }),
      ]);
      onSuccess(updated);
    },
    onError: (mutationError: unknown) => {
      setError(describeError(mutationError));
    },
  });

  const slotsError = slotsQuery.error ? describeError(slotsQuery.error) : null;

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
        aria-labelledby="reschedule-dialog-title"
      >
        <h2 id="reschedule-dialog-title">Đổi lịch khám</h2>
        <p className="dialog__subtitle">
          Bác sĩ: <strong>{doctorLabel(visit.doctor)}</strong> · Lịch hiện tại:{" "}
          <strong>{formatDateTime(visit.starts_at)}</strong>
        </p>

        <DateAvailabilityStrip
          doctorId={visit.doctor.id}
          selectedDate={date}
          onSelectDate={(nextDate) => {
            setDate(nextDate);
            setSlot(null);
            setError(null);
          }}
        />

        <label className="field field--inline">
          <span>Hoặc chọn ngày</span>
          <input
            type="date"
            value={date}
            min={todayInBookingZone()}
            onChange={(event) => {
              setDate(event.target.value);
              setSlot(null);
              setError(null);
            }}
          />
        </label>

        <SlotList
          slots={slotsQuery.data}
          isLoading={slotsQuery.isPending}
          error={slotsError}
          selectedSlot={slot}
          disabled={rescheduleMutation.isPending}
          onSelect={(startsAt) => {
            setSlot(startsAt);
            setError(null);
          }}
          onRetry={() => {
            void slotsQuery.refetch();
          }}
        />

        {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

        <div className="dialog__actions">
          <button type="button" className="button button--ghost" onClick={onClose}>
            Đóng
          </button>
          <button
            type="button"
            className="button button--primary"
            disabled={!slot || rescheduleMutation.isPending}
            onClick={() => {
              if (slot) {
                rescheduleMutation.mutate(slot);
              }
            }}
          >
            {rescheduleMutation.isPending ? "Đang đổi lịch…" : "Xác nhận đổi lịch"}
          </button>
        </div>
      </div>
    </div>
  );
}
