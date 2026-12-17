import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bookVisit,
  fetchAvailability,
  fetchAvailabilityDays,
  fetchSpecialties,
} from "../../api/clinic";
import { ConflictError, describeError, type ErrorDescription } from "../../api/client";
import { clearHold, readHold, saveHold } from "../../bookingHold";
import { ErrorBanner, StatusBanner, WarningBanner } from "../../components/Banners";
import {
  CalendarCheckIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  MoonIcon,
  StethoscopeIcon,
  SunIcon,
  SunriseIcon,
  SunsetIcon,
} from "../../components/Icons";
import { goTo, useHash } from "../../hashRoute";
import { dayLabel, doctorLabel, roomLabel } from "../../labels";
import { groupSlotsByPeriod, type SlotPeriodId } from "../../slotPeriods";
import { formatDate, formatDateTime, formatTime, todayInBookingZone } from "../../time";
import type { Account, DoctorDay, FreeDay, Slot } from "../../types";
import { bookingHref, bookingSpecialty, siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

const PERIOD_ICONS: Record<SlotPeriodId, ReactNode> = {
  dawn: <MoonIcon />,
  morning: <SunriseIcon />,
  afternoon: <SunIcon />,
  evening: <SunsetIcon />,
};

/** The slot chosen on the page, by its doctor and start: the rest is read from the day's list,
 * so a slot someone else takes meanwhile is seen as gone. */
interface Choice {
  doctorId: string;
  startsAt: string;
}

/** Booking a visit, open to anyone: a specialty, a day of the next two weeks with how many slots
 * are free on it, then the doctors working that day with their rooms and free slots. Only the
 * slots offered can be chosen. A visitor signs in to book, and comes back to the same slot. */
export function BookingPage({ account }: { account?: Account }): ReactNode {
  const queryClient = useQueryClient();
  const specialtyId = bookingSpecialty(useHash());
  // A slot held while signing in opens the page again, on its day, chosen.
  const [held] = useState(readHold);
  const [chosenDay, setChosenDay] = useState<string | null>(held?.date ?? null);
  const [choice, setChoice] = useState<Choice | null>(
    held ? { doctorId: held.doctorId, startsAt: held.startsAt } : null,
  );
  // The doctor whose slots show: null lets the page pick (the only doctor free that day), "" is
  // none. A held slot opens its doctor.
  const [expanded, setExpanded] = useState<string | null>(held?.doctorId ?? null);
  const [reason, setReason] = useState(held?.reason ?? "");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const confirmRef = useRef<HTMLElement>(null);

  useEffect(() => {
    // Signed in, the held slot is the patient's choice now; the hold has done its work.
    if (account && held) {
      clearHold();
    }
  }, [account, held]);

  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const daysQuery = useQuery({
    queryKey: ["availability-days", specialtyId],
    queryFn: () => fetchAvailabilityDays(specialtyId || undefined),
  });
  const day = chosenDay ?? firstFreeDay(daysQuery.data);
  const doctorsQuery = useQuery({
    queryKey: ["availability", day, specialtyId],
    queryFn: () => fetchAvailability(day ?? "", specialtyId || undefined),
    enabled: day !== null,
  });

  const chosenDoctor = choice
    ? doctorsQuery.data?.find((entry) => entry.doctor.id === choice.doctorId)
    : undefined;
  const chosenSlot = chosenDoctor?.slots.find((slot) => slot.starts_at === choice?.startsAt);
  // Chosen, the day's list read, and the slot no longer in it: someone else took it.
  const choiceGone = choice !== null && doctorsQuery.isSuccess && chosenSlot === undefined;
  const freeDoctors = doctorsQuery.data?.filter((entry) => entry.slots.length > 0) ?? [];
  const openDoctorId = expanded ?? (freeDoctors.length === 1 ? freeDoctors[0].doctor.id : null);

  function clearFeedback(): void {
    setNotice(null);
    setError(null);
  }

  function choose(next: Choice | null): void {
    setChoice(next);
    clearFeedback();
    if (next !== null) {
      showConfirmOnNarrowScreens();
    }
  }

  function showConfirmOnNarrowScreens(): void {
    // On one column the confirmation is under every doctor of the day.
    if (window.matchMedia?.("(max-width: 980px)").matches) {
      confirmRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    }
  }

  function reloadAvailability(): Promise<unknown> {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ["availability-days"] }),
      queryClient.invalidateQueries({ queryKey: ["availability"] }),
    ]);
  }

  const bookMutation = useMutation({
    mutationFn: bookVisit,
    onSuccess: (visit) => {
      setError(null);
      setNotice(
        `Đặt lịch thành công. Mã lịch của bạn: ${visit.booking_code ?? "—"}. ` +
          "Vui lòng đọc mã này cho lễ tân khi đến khám.",
      );
      setChoice(null);
      setReason("");
      void reloadAvailability();
      void queryClient.invalidateQueries({ queryKey: ["visits"] });
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(describeError(mutationError));
      // Only a taken slot is gone for good; for the other refusals the choice stays.
      if (mutationError instanceof ConflictError) {
        setChoice(null);
        void reloadAvailability();
      }
    },
  });

  function pickSpecialty(): void {
    // Another specialty has other free days: the page opens on its first one.
    setChosenDay(null);
    setExpanded(null);
    choose(null);
  }

  function signInToBook(): void {
    if (!choice || !day) {
      return;
    }
    saveHold({
      doctorId: choice.doctorId,
      startsAt: choice.startsAt,
      date: day,
      reason,
      returnHash: bookingHref(specialtyId || undefined),
    });
    goTo(siteHref("sign-in"));
  }

  const specialties = specialtiesQuery.data ?? [];

  return (
    <SiteFrame
      account={account}
      page="booking"
      title="Đặt lịch khám"
      subtitle="Chọn ngày, rồi chọn một giờ còn trống của bác sĩ. Giờ hiển thị theo giờ Việt Nam (GMT+7)."
    >
      <main className="container layout">
        <section className="panel" aria-labelledby="choose-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <CalendarIcon />
              </span>
              <div>
                <p className="panel__step">Bước 1</p>
                <h2 id="choose-heading">Chọn ngày và giờ khám</h2>
                <p className="panel__subtitle">Bác sĩ, phòng khám và giờ còn trống từng ngày</p>
              </div>
            </div>
          </div>

          {specialties.length > 0 ? (
            <nav className="filter-chips" aria-label="Chuyên khoa">
              <a
                className="filter-chip"
                href={bookingHref()}
                aria-current={specialtyId === "" ? "true" : undefined}
                onClick={pickSpecialty}
              >
                Tất cả
              </a>
              {specialties.map((specialty) => (
                <a
                  key={specialty.id}
                  className="filter-chip"
                  href={bookingHref(specialty.id)}
                  aria-current={specialty.id === specialtyId ? "true" : undefined}
                  onClick={pickSpecialty}
                >
                  {specialty.name}
                </a>
              ))}
            </nav>
          ) : null}
          {specialtiesQuery.error ? (
            <ErrorBanner
              message={describeError(specialtiesQuery.error).message}
              onRetry={() => {
                void specialtiesQuery.refetch();
              }}
            />
          ) : null}

          <FreeDayStrip
            days={daysQuery.data}
            isLoading={daysQuery.isPending}
            error={daysQuery.error ? describeError(daysQuery.error) : null}
            selected={day}
            onSelect={(next) => {
              setChosenDay(next);
              setExpanded(null);
              choose(null);
            }}
            onRetry={() => {
              void daysQuery.refetch();
            }}
          />

          {day ? (
            <DoctorDayList
              day={day}
              doctors={doctorsQuery.data}
              isLoading={doctorsQuery.isPending}
              error={doctorsQuery.error ? describeError(doctorsQuery.error) : null}
              choice={choiceGone ? null : choice}
              openDoctorId={openDoctorId}
              disabled={bookMutation.isPending}
              onToggle={(doctorId) => {
                setExpanded(doctorId === openDoctorId ? "" : doctorId);
              }}
              onChoose={choose}
              onRetry={() => {
                void doctorsQuery.refetch();
              }}
            />
          ) : null}
        </section>

        <div className="side-column">
          <section
            ref={confirmRef}
            className="panel panel--sticky"
            aria-labelledby="confirm-heading"
          >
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
                if (!chosenDoctor || !chosenSlot) {
                  return;
                }
                if (!account) {
                  signInToBook();
                  return;
                }
                clearFeedback();
                bookMutation.mutate({
                  doctor_id: chosenDoctor.doctor.id,
                  starts_at: chosenSlot.starts_at,
                  reason: reason.trim() === "" ? null : reason.trim(),
                });
              }}
            >
              <ChosenSlot entry={chosenDoctor} slot={chosenSlot} />
              {choiceGone ? (
                <WarningBanner>
                  Giờ khám bạn chọn vừa có người đặt hoặc không còn nhận. Hãy chọn giờ khác.
                </WarningBanner>
              ) : null}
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
                disabled={!chosenSlot || bookMutation.isPending}
              >
                {account
                  ? bookMutation.isPending
                    ? "Đang đặt lịch…"
                    : "Đặt lịch khám"
                  : "Đăng nhập để đặt lịch"}
              </button>
              {account ? null : (
                <p className="form-note">
                  Chưa có tài khoản? Bạn tạo được ngay ở bước sau. Đăng nhập hoặc đăng ký xong,
                  trang quay lại đúng giờ bạn đã chọn.
                </p>
              )}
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

/** The first day with a free slot; none when no day has one, and the page says so. */
function firstFreeDay(days: FreeDay[] | undefined): string | null {
  return days?.find((entry) => entry.free_slots > 0)?.date ?? null;
}

/** 18/12/2026, from a YYYY-MM-DD date. */
function calendarDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

interface FreeDayStripProps {
  days: FreeDay[] | undefined;
  isLoading: boolean;
  error: ErrorDescription | null;
  selected: string | null;
  onSelect: (date: string) => void;
  onRetry: () => void;
}

/** The next days on one row that scrolls sideways, each with how many slots are free. */
function FreeDayStrip({
  days,
  isLoading,
  error,
  selected,
  onSelect,
  onRetry,
}: FreeDayStripProps): ReactNode {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    // The chosen day in view, such as a held slot's day two weeks ahead.
    const list = listRef.current;
    const chip = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!list || !chip) {
      return;
    }
    const left = chip.offsetLeft;
    if (left < list.scrollLeft || left + chip.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = Math.max(0, left - 8);
    }
  }, [days, selected]);

  function scrollDays(direction: -1 | 1): void {
    const list = listRef.current;
    list?.scrollBy?.({ left: direction * list.clientWidth * 0.8, behavior: "smooth" });
  }

  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải những ngày còn giờ trống…
      </p>
    );
  }
  if (error) {
    return <ErrorBanner message={error.message} traceId={error.traceId} onRetry={onRetry} />;
  }
  if (!days || days.every((entry) => entry.free_slots === 0)) {
    return (
      <div className="empty">
        <span className="empty__icon" aria-hidden="true">
          <CalendarIcon />
        </span>
        <p className="empty__title">Chưa còn giờ trống trong {days?.length ?? 14} ngày tới.</p>
        <p className="empty__hint">Hãy chọn chuyên khoa khác hoặc gọi hotline để được hỗ trợ.</p>
      </div>
    );
  }
  const today = todayInBookingZone();
  return (
    <div className="day-strip day-strip--scroll">
      <span className="day-strip__label" id="free-days-label">
        Ngày khám
      </span>
      <div className="day-strip__scroller">
        {/* For the mouse: the keyboard reaches every day with Tab, and a finger swipes. */}
        <button
          type="button"
          className="day-strip__arrow"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => {
            scrollDays(-1);
          }}
        >
          <ChevronLeftIcon />
        </button>
        <ul ref={listRef} className="day-strip__list" aria-labelledby="free-days-label">
          {days.map((entry) => {
            const label = dayLabel(entry.date, today);
            const full = entry.free_slots === 0;
            return (
              <li key={entry.date}>
                <button
                  type="button"
                  className="day-chip"
                  aria-pressed={entry.date === selected}
                  aria-label={`${label} (${calendarDate(entry.date)}): ${
                    full ? "kín lịch" : `${entry.free_slots} giờ trống`
                  }`}
                  disabled={full}
                  onClick={() => {
                    onSelect(entry.date);
                  }}
                >
                  <span className="day-chip__day">{label}</span>
                  <span className="day-chip__count">
                    {full ? "Kín lịch" : `${entry.free_slots} giờ trống`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          className="day-strip__arrow"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => {
            scrollDays(1);
          }}
        >
          <ChevronRightIcon />
        </button>
      </div>
    </div>
  );
}

/** P.201 · Tầng 2: the room in a doctor's row; the confirmation names it in full. */
function shortRoomLabel(room: { code: string; floor: number | null }): string {
  return room.floor === null ? room.code : `${room.code} · Tầng ${room.floor}`;
}

interface DoctorDayListProps {
  day: string;
  doctors: DoctorDay[] | undefined;
  isLoading: boolean;
  error: ErrorDescription | null;
  choice: Choice | null;
  openDoctorId: string | null;
  disabled: boolean;
  onToggle: (doctorId: string) => void;
  onChoose: (choice: Choice) => void;
  onRetry: () => void;
}

/** The doctors working that day, one row each with how many slots they have free and the
 * earliest; one at a time opens on its slots. */
function DoctorDayList({
  day,
  doctors,
  isLoading,
  error,
  choice,
  openDoctorId,
  disabled,
  onToggle,
  onChoose,
  onRetry,
}: DoctorDayListProps): ReactNode {
  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải bác sĩ và giờ trống…
      </p>
    );
  }
  if (error) {
    return <ErrorBanner message={error.message} traceId={error.traceId} onRetry={onRetry} />;
  }
  if (!doctors || doctors.length === 0) {
    return <p className="empty__hint">Không có bác sĩ làm việc ngày {calendarDate(day)}.</p>;
  }
  return (
    <ul className="doctor-days" aria-label={`Bác sĩ làm việc ngày ${calendarDate(day)}`}>
      {doctors.map((entry) => {
        const name = doctorLabel(entry.doctor);
        const nameId = `doctor-day-${entry.doctor.id}`;
        const panelId = `doctor-slots-${entry.doctor.id}`;
        const full = entry.slots.length === 0;
        const open = !full && entry.doctor.id === openDoctorId;
        return (
          <li
            key={entry.doctor.id}
            className={open ? "doctor-day doctor-day--open" : "doctor-day"}
            aria-labelledby={nameId}
          >
            <h3 className="doctor-day__heading">
              <button
                type="button"
                className="doctor-day__toggle"
                aria-expanded={full ? undefined : open}
                aria-controls={open ? panelId : undefined}
                disabled={full}
                onClick={() => {
                  onToggle(entry.doctor.id);
                }}
              >
                <span className="doctor-tile__avatar" aria-hidden="true">
                  <StethoscopeIcon />
                </span>
                <span className="doctor-day__who">
                  <span className="doctor-day__name" id={nameId}>
                    {name}
                  </span>
                  <span className="doctor-day__meta">
                    {entry.doctor.specialty_name} · {entry.doctor.slot_minutes} phút mỗi lượt
                  </span>
                </span>
                <span className="doctor-day__facts">
                  <span
                    className={entry.room ? "room-badge" : "room-badge room-badge--none"}
                    title={entry.room ? roomLabel(entry.room) : undefined}
                  >
                    {entry.room ? shortRoomLabel(entry.room) : "Chưa xếp phòng"}
                  </span>
                  <span className="doctor-day__summary">
                    {full ? (
                      "Đã kín lịch"
                    ) : (
                      <>
                        {entry.slots.length} giờ trống · từ{" "}
                        <strong>{formatTime(entry.slots[0].starts_at)}</strong>
                      </>
                    )}
                  </span>
                </span>
                {full ? null : <ChevronDownIcon className="doctor-day__chevron" />}
              </button>
            </h3>
            {open ? (
              <div id={panelId} className="doctor-day__panel">
                <DoctorSlots
                  name={name}
                  slots={entry.slots}
                  chosen={choice?.doctorId === entry.doctor.id ? choice.startsAt : null}
                  disabled={disabled}
                  onChoose={(startsAt) => {
                    onChoose({ doctorId: entry.doctor.id, startsAt });
                  }}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

interface DoctorSlotsProps {
  name: string;
  slots: Slot[];
  chosen: string | null;
  disabled: boolean;
  onChoose: (startsAt: string) => void;
}

/** A doctor's free slots of one time of day; the others are a tab away. */
function DoctorSlots({ name, slots, chosen, disabled, onChoose }: DoctorSlotsProps): ReactNode {
  const [picked, setPicked] = useState<SlotPeriodId | null>(null);
  const periods = groupSlotsByPeriod(slots);
  // The period picked, else the chosen slot's, else the earliest.
  const active =
    periods.find((period) => period.id === picked) ??
    periods.find((period) => period.slots.some((slot) => slot.starts_at === chosen)) ??
    periods[0];

  return (
    <>
      <div className="period-tabs" role="group" aria-label={`Buổi khám của ${name}`}>
        {periods.map((period) => (
          <button
            key={period.id}
            type="button"
            className={`period-tab slot-group--${period.id}`}
            aria-pressed={period.id === active.id}
            onClick={() => {
              setPicked(period.id);
            }}
          >
            <span className="slot-group__icon" aria-hidden="true">
              {PERIOD_ICONS[period.id]}
            </span>
            {period.label} <span className="period-tab__count">{period.slots.length}</span>
          </button>
        ))}
      </div>
      <ul className="slot-grid" aria-label={`Giờ trống của ${name}`}>
        {active.slots.map((slot) => (
          <li key={slot.starts_at}>
            <button
              type="button"
              className="slot"
              aria-pressed={slot.starts_at === chosen}
              title={formatDateTime(slot.starts_at)}
              disabled={disabled}
              onClick={() => {
                onChoose(slot.starts_at);
              }}
            >
              {formatTime(slot.starts_at)}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function ChosenSlot({ entry, slot }: { entry?: DoctorDay; slot?: Slot }): ReactNode {
  return (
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
          {entry && slot
            ? `${formatTime(slot.starts_at)} · ${formatDate(slot.starts_at)}`
            : "Chưa chọn giờ khám"}
        </p>
        {entry && slot ? (
          <p className="slot-summary__meta">
            {doctorLabel(entry.doctor)} · {entry.doctor.specialty_name}
            {entry.room ? ` · ${roomLabel(entry.room)}` : ""}
          </p>
        ) : null}
      </div>
    </div>
  );
}
