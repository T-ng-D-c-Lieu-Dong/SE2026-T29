import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bookVisit, fetchDoctorSlots, fetchDoctors, fetchSpecialties } from "../../api/clinic";
import { ConflictError, describeError, type ErrorDescription } from "../../api/client";
import {
  createSlotHold,
  fetchDoctorSlotMap,
  getBookingHolderToken,
  releaseSlotHold,
} from "../../api/live";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { DateAvailabilityStrip } from "../../components/DateAvailabilityStrip";
import { CalendarCheckIcon, ClockIcon, UserIcon } from "../../components/Icons";
import { SlotList } from "../../components/SlotList";
import { SlotMap } from "../../components/SlotMap";
import { downloadVisitIcs } from "../../ics";
import { goTo, useHash } from "../../hashRoute";
import { doctorLabel } from "../../labels";
import { formatDate, formatTime, todayInBookingZone } from "../../time";
import type { Account, Doctor, Visit } from "../../types";
import { siteHref, siteQueryFromHash } from "./routes";
import { SiteFrame } from "./SiteFrame";

const DRAFT_KEY = "clinic.booking.draft";

interface BookingDraft {
  specialtyId: string;
  doctorId: string;
  date: string;
  slot: string | null;
  reason: string;
}

function readDraft(): BookingDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as BookingDraft) : null;
  } catch {
    return null;
  }
}

/** Booking a visit: a specialty or doctor search, a day and free slot, then confirming. */
export function BookingPage({ account }: { account?: Account }): ReactNode {
  const queryClient = useQueryClient();
  const hash = useHash();
  const query = siteQueryFromHash(hash);
  const querySpecialty = query.get("specialty") ?? "";
  const queryDoctor = query.get("doctor") ?? "";

  const [draft] = useState<BookingDraft | null>(() => (account ? readDraft() : null));
  const [specialtyId, setSpecialtyId] = useState(() => querySpecialty || draft?.specialtyId || "");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [pendingDoctorId, setPendingDoctorId] = useState(
    () => queryDoctor || draft?.doctorId || "",
  );
  const [chosenDoctor, setDoctor] = useState<Doctor | null>(null);
  const [holderToken] = useState(() => getBookingHolderToken());
  const [activeHold, setActiveHold] = useState<{ id: string; expiresAt: string } | null>(null);
  const [date, setDate] = useState(() => draft?.date || todayInBookingZone());
  const [slot, setSlot] = useState<string | null>(() => draft?.slot ?? null);
  const [reason, setReason] = useState(() => draft?.reason ?? "");
  const [createdVisit, setCreatedVisit] = useState<Visit | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);

  useEffect(() => {
    if (account && draft) {
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // Ignore storage errors in restricted contexts.
      }
    }
  }, [account, draft]);

  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const searchTerm = doctorSearch.trim();
  const hasDoctorFilter = specialtyId !== "" || searchTerm !== "" || pendingDoctorId !== "";
  const doctorsQuery = useQuery({
    queryKey: ["doctors", specialtyId, searchTerm],
    queryFn: () =>
      searchTerm
        ? fetchDoctors(specialtyId || undefined, searchTerm)
        : fetchDoctors(specialtyId || undefined),
    enabled: hasDoctorFilter,
  });

  const doctor =
    chosenDoctor ??
    (pendingDoctorId
      ? (doctorsQuery.data?.find((item) => item.id === pendingDoctorId) ?? null)
      : null);
  const effectiveSpecialtyId = specialtyId || doctor?.specialty.id || "";

  const slotMapQuery = useQuery({
    queryKey: ["doctor-slot-map", doctor?.id, date, holderToken],
    queryFn: () => fetchDoctorSlotMap(doctor?.id ?? "", date, holderToken),
    enabled: doctor !== null,
    refetchInterval: 15_000,
  });

  const slotsQuery = useQuery({
    queryKey: ["doctor-slots", doctor?.id, date],
    queryFn: () => fetchDoctorSlots(doctor?.id ?? "", date),
    enabled: doctor !== null && slotMapQuery.data === undefined,
  });

  const holdMutation = useMutation({
    mutationFn: ({ doctorId, startsAt }: { doctorId: string; startsAt: string }) =>
      createSlotHold(doctorId, startsAt, holderToken),
    onSuccess: (hold) => {
      setActiveHold({ id: hold.id, expiresAt: hold.expires_at });
      void queryClient.invalidateQueries({ queryKey: ["doctor-slot-map"] });
    },
    onError: (mutationError: unknown) => {
      if (mutationError instanceof ConflictError) {
        setSlot(null);
        setActiveHold(null);
        setError(describeError(mutationError));
        void queryClient.invalidateQueries({ queryKey: ["doctor-slot-map"] });
      }
    },
  });

  function clearFeedback(): void {
    setNotice(null);
    setError(null);
    setCreatedVisit(null);
    setCopiedCode(false);
  }

  function releaseCurrentHold(): void {
    if (activeHold) {
      void releaseSlotHold(activeHold.id, holderToken).catch(() => undefined);
      setActiveHold(null);
    }
  }

  const bookMutation = useMutation({
    mutationFn: bookVisit,
    onSuccess: (visit) => {
      setError(null);
      setCreatedVisit(visit);
      setNotice(
        `Đặt lịch thành công. Mã lịch của bạn: ${visit.booking_code ?? "—"}. ` +
          "Vui lòng đọc mã này cho lễ tân khi đến khám.",
      );
      setSlot(null);
      setActiveHold(null);
      setReason("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-slot-map"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-available-days"] }),
        queryClient.invalidateQueries({ queryKey: ["clinic-live-status"] }),
        queryClient.invalidateQueries({ queryKey: ["visits"] }),
      ]);
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setCreatedVisit(null);
      setError(describeError(mutationError));
      if (mutationError instanceof ConflictError) {
        setSlot(null);
        setActiveHold(null);
        void queryClient.invalidateQueries({ queryKey: ["doctor-slots"] });
        void queryClient.invalidateQueries({ queryKey: ["doctor-slot-map"] });
        void queryClient.invalidateQueries({ queryKey: ["doctor-available-days"] });
      }
    },
  });

  const slotsError =
    (slotMapQuery.error ?? slotsQuery.error)
      ? describeError(slotMapQuery.error ?? slotsQuery.error)
      : null;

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

          <div className="field-row">
            <label className="field">
              <span>Chuyên khoa</span>
              <select
                name="specialty"
                value={effectiveSpecialtyId}
                onChange={(event) => {
                  setSpecialtyId(event.target.value);
                  setPendingDoctorId("");
                  setDoctor(null);
                  setSlot(null);
                  releaseCurrentHold();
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

            <label className="field">
              <span>Tìm nhanh bác sĩ</span>
              <input
                type="search"
                name="doctor_search"
                placeholder="Nhập tên bác sĩ…"
                value={doctorSearch}
                onChange={(event) => {
                  setDoctorSearch(event.target.value);
                  setPendingDoctorId("");
                  clearFeedback();
                }}
              />
            </label>
          </div>

          {specialtiesQuery.error ? (
            <ErrorBanner
              message={describeError(specialtiesQuery.error).message}
              onRetry={() => {
                void specialtiesQuery.refetch();
              }}
            />
          ) : null}

          {hasDoctorFilter ? (
            <DoctorPicker
              doctors={doctorsQuery.data}
              isLoading={doctorsQuery.isPending}
              selectedId={doctor?.id ?? null}
              onSelect={(chosen) => {
                setDoctor(chosen);
                setPendingDoctorId("");
                setSlot(null);
                clearFeedback();
              }}
            />
          ) : null}

          {doctor ? (
            <>
              <DateAvailabilityStrip
                doctorId={doctor.id}
                selectedDate={date}
                onSelectDate={(nextDate) => {
                  setDate(nextDate);
                  setSlot(null);
                  clearFeedback();
                }}
              />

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
              {slotMapQuery.data !== undefined ? (
                <SlotMap
                  entries={slotMapQuery.data}
                  isLoading={slotMapQuery.isPending}
                  error={slotsError}
                  selectedSlot={slot}
                  holdExpiresAt={activeHold?.expiresAt ?? null}
                  disabled={bookMutation.isPending}
                  onSelect={(startsAt) => {
                    setSlot(startsAt);
                    clearFeedback();
                    holdMutation.mutate({ doctorId: doctor.id, startsAt });
                  }}
                  onRetry={() => {
                    void slotMapQuery.refetch();
                  }}
                />
              ) : (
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
              )}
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
                  <p className="panel__subtitle">
                    {account ? "Kiểm tra lại trước khi đặt" : "Đăng nhập ở bước cuối để hoàn tất"}
                  </p>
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
                if (!account) {
                  try {
                    sessionStorage.setItem(
                      DRAFT_KEY,
                      JSON.stringify({
                        specialtyId: specialtyId || doctor.specialty.id,
                        doctorId: doctor.id,
                        date,
                        slot,
                        reason,
                      } satisfies BookingDraft),
                    );
                  } catch {
                    // Ignore storage errors.
                  }
                  goTo(siteHref("sign-in"));
                  return;
                }
                clearFeedback();
                bookMutation.mutate({
                  doctor_id: doctor.id,
                  starts_at: slot,
                  reason: reason.trim() === "" ? null : reason.trim(),
                  ...(activeHold ? { holder_token: holderToken } : {}),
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
                {!account
                  ? "Đăng nhập để đặt lịch"
                  : bookMutation.isPending
                    ? "Đang đặt lịch…"
                    : "Đặt lịch khám"}
              </button>
            </form>

            <div className="feedback">
              {notice ? <StatusBanner message={notice} /> : null}
              {createdVisit ? (
                <div className="booking-receipt">
                  {createdVisit.booking_code ? (
                    <button
                      type="button"
                      className="button button--ghost button--sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(createdVisit.booking_code ?? "");
                        setCopiedCode(true);
                      }}
                    >
                      {copiedCode ? "Đã sao chép mã" : `Sao chép mã ${createdVisit.booking_code}`}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button button--ghost button--sm"
                    onClick={() => {
                      downloadVisitIcs(createdVisit);
                    }}
                  >
                    Thêm vào lịch (.ics)
                  </button>
                  <a className="button button--ghost button--sm" href={siteHref("visits")}>
                    Xem lịch của tôi
                  </a>
                </div>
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
    return <p className="empty__hint">Không tìm thấy bác sĩ phù hợp đang nhận lịch.</p>;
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
              {doctor.specialty.name}
              {doctor.room ? ` · ${doctor.room}` : ""} · {doctor.slot_minutes} phút mỗi lượt
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
