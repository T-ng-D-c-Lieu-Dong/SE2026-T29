import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bookVisit, fetchDoctorSlots, fetchDoctors, fetchSpecialties } from "../../api/clinic";
import { ConflictError, describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { CalendarCheckIcon, ClockIcon, UserIcon } from "../../components/Icons";
import { SlotList } from "../../components/SlotList";
import { doctorLabel } from "../../labels";
import { formatDate, formatTime, todayInBookingZone } from "../../time";
import type { Account, Doctor } from "../../types";
import { siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

/** Booking a visit: a specialty, one of its doctors, a day and a free slot, then confirming. */
export function BookingPage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [specialtyId, setSpecialtyId] = useState("");
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [date, setDate] = useState(() => todayInBookingZone());
  const [slot, setSlot] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);

  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const doctorsQuery = useQuery({
    queryKey: ["doctors", specialtyId],
    queryFn: () => fetchDoctors(specialtyId),
    enabled: specialtyId !== "",
  });
  const slotsQuery = useQuery({
    queryKey: ["doctor-slots", doctor?.id, date],
    queryFn: () => fetchDoctorSlots(doctor?.id ?? "", date),
    enabled: doctor !== null,
  });

  function clearFeedback(): void {
    setNotice(null);
    setError(null);
  }

  const bookMutation = useMutation({
    mutationFn: bookVisit,
    onSuccess: (visit) => {
      setError(null);
      setNotice(
        `Đặt lịch thành công. Mã lịch của bạn: ${visit.booking_code ?? "—"}. ` +
          "Vui lòng đọc mã này cho lễ tân khi đến khám.",
      );
      setSlot(null);
      setReason("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
        queryClient.invalidateQueries({ queryKey: ["visits"] }),
      ]);
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(describeError(mutationError));
      // Only a taken slot is gone for good; for the other refusals the choice stays.
      if (mutationError instanceof ConflictError) {
        setSlot(null);
        void queryClient.invalidateQueries({ queryKey: ["doctor-slots"] });
      }
    },
  });

  const slotsError = slotsQuery.error ? describeError(slotsQuery.error) : null;

  return (
    <SiteFrame
      account={account}
      page="booking"
      title="Đặt lịch khám"
      subtitle="Chọn chuyên khoa, bác sĩ và giờ khám. Giờ hiển thị theo giờ Việt Nam (GMT+7)."
    >
      <main className="container layout">
        <section className="panel" aria-labelledby="choose-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <UserIcon />
              </span>
              <div>
                <p className="panel__step">Bước 1</p>
                <h2 id="choose-heading">Chọn bác sĩ và giờ khám</h2>
                <p className="panel__subtitle">Mỗi lượt khám dài theo từng bác sĩ</p>
              </div>
            </div>
          </div>

          <label className="field">
            <span>Chuyên khoa</span>
            <select
              name="specialty"
              value={specialtyId}
              onChange={(event) => {
                setSpecialtyId(event.target.value);
                setDoctor(null);
                setSlot(null);
                clearFeedback();
              }}
            >
              <option value="">— Chọn chuyên khoa —</option>
              {specialtiesQuery.data?.map((specialty) => (
                <option key={specialty.id} value={specialty.id}>
                  {specialty.name}
                </option>
              ))}
            </select>
          </label>
          {specialtiesQuery.error ? (
            <ErrorBanner
              message={describeError(specialtiesQuery.error).message}
              onRetry={() => {
                void specialtiesQuery.refetch();
              }}
            />
          ) : null}

          {specialtyId !== "" ? (
            <DoctorPicker
              doctors={doctorsQuery.data}
              isLoading={doctorsQuery.isPending}
              selectedId={doctor?.id ?? null}
              onSelect={(chosen) => {
                setDoctor(chosen);
                setSlot(null);
                clearFeedback();
              }}
            />
          ) : null}

          {doctor ? (
            <>
              <label className="field field--inline">
                <span>Ngày khám</span>
                <input
                  type="date"
                  name="visit_date"
                  value={date}
                  min={todayInBookingZone()}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setSlot(null);
                    clearFeedback();
                  }}
                />
              </label>
              <SlotList
                slots={slotsQuery.data}
                isLoading={slotsQuery.isPending}
                error={slotsError}
                selectedSlot={slot}
                disabled={bookMutation.isPending}
                onSelect={(startsAt) => {
                  setSlot(startsAt);
                  clearFeedback();
                }}
                onRetry={() => {
                  void slotsQuery.refetch();
                }}
              />
            </>
          ) : null}
        </section>

        <div className="side-column">
          <section className="panel" aria-labelledby="confirm-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <CalendarCheckIcon />
                </span>
                <div>
                  <p className="panel__step">Bước 2</p>
                  <h2 id="confirm-heading">Xác nhận lịch khám</h2>
                  <p className="panel__subtitle">Kiểm tra lại trước khi đặt</p>
                </div>
              </div>
            </div>

            <form
              className="booking-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!doctor || !slot) {
                  return;
                }
                clearFeedback();
                bookMutation.mutate({
                  doctor_id: doctor.id,
                  starts_at: slot,
                  reason: reason.trim() === "" ? null : reason.trim(),
                });
              }}
            >
              <div
                className={`slot-summary ${slot ? "slot-summary--active" : "slot-summary--empty"}`}
                aria-live="polite"
              >
                <span className="slot-summary__icon" aria-hidden="true">
                  <ClockIcon />
                </span>
                <div>
                  <p className="slot-summary__label">Lịch đã chọn</p>
                  <p className="slot-summary__value">
                    {doctor && slot
                      ? `${formatTime(slot)} · ${formatDate(slot)}`
                      : "Chưa chọn bác sĩ và giờ"}
                  </p>
                  {doctor && slot ? (
                    <p className="slot-summary__meta">
                      {doctorLabel(doctor)}
                      {doctor.room ? ` · ${doctor.room}` : ""}
                    </p>
                  ) : null}
                </div>
              </div>
              <label className="field">
                <span>Lý do khám (không bắt buộc)</span>
                <textarea
                  name="reason"
                  rows={3}
                  maxLength={500}
                  placeholder="Ví dụ: đau đầu kéo dài 3 ngày"
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                  }}
                />
              </label>
              <button
                type="submit"
                className="button button--primary"
                disabled={!doctor || !slot || bookMutation.isPending}
              >
                {bookMutation.isPending ? "Đang đặt lịch…" : "Đặt lịch khám"}
              </button>
            </form>

            <div className="feedback">
              {notice ? <StatusBanner message={notice} /> : null}
              {notice ? (
                <a className="button button--ghost" href={siteHref("visits")}>
                  Xem lịch của tôi
                </a>
              ) : null}
              {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
            </div>
          </section>
        </div>
      </main>
    </SiteFrame>
  );
}

interface DoctorPickerProps {
  doctors: Doctor[] | undefined;
  isLoading: boolean;
  selectedId: string | null;
  onSelect: (doctor: Doctor) => void;
}

function DoctorPicker({ doctors, isLoading, selectedId, onSelect }: DoctorPickerProps): ReactNode {
  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải danh sách bác sĩ…
      </p>
    );
  }
  if (!doctors || doctors.length === 0) {
    return <p className="empty__hint">Chuyên khoa này chưa có bác sĩ nhận lịch.</p>;
  }
  return (
    <ul className="doctor-list" aria-label="Bác sĩ">
      {doctors.map((doctor) => (
        <li key={doctor.id}>
          <button
            type="button"
            className="doctor-card"
            aria-pressed={doctor.id === selectedId}
            onClick={() => {
              onSelect(doctor);
            }}
          >
            <span className="doctor-card__name">{doctorLabel(doctor)}</span>
            <span className="doctor-card__meta">
              {doctor.room ? `${doctor.room} · ` : ""}
              {doctor.slot_minutes} phút mỗi lượt
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
