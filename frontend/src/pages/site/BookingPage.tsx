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
import { createFamilyMember, fetchFamilyMembers, joinWaitlist } from "../../api/patientExperience";
import { QUICK_REASON_CHIPS } from "../../clinicInfo";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { BookingTicketCard } from "../../components/BookingTicketCard";
import { DateAvailabilityStrip } from "../../components/DateAvailabilityStrip";
import { DoctorAvatar } from "../../components/DoctorAvatar";
import { CalendarCheckIcon, ClockIcon, UserIcon } from "../../components/Icons";
import { InlineAuthModal } from "../../components/InlineAuthModal";
import { SlotList } from "../../components/SlotList";
import { SlotMap } from "../../components/SlotMap";
import { useHash } from "../../hashRoute";
import { doctorLabel, formatMoney, RELATIONSHIP_LABELS } from "../../labels";
import { formatDate, formatTime, todayInBookingZone } from "../../time";
import type {
  Account,
  Doctor,
  FamilyRelationship,
  Gender,
  Visit,
  WaitlistPeriod,
} from "../../types";
import { doctorDetailHref, siteQueryFromHash } from "./routes";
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

/** Modern 3-step booking flow: doctor & cinema-style live slot picker, family member / visit type
 * selector, inline auth modal without losing held slot, waitlist fallback, and QR e-ticket receipt. */
export function BookingPage({ account }: { account?: Account }): ReactNode {
  const queryClient = useQueryClient();
  const hash = useHash();
  const query = siteQueryFromHash(hash);
  const querySpecialty = query.get("specialty") ?? "";
  const queryDoctor = query.get("doctor") ?? "";
  const queryDate = query.get("date") ?? "";
  const querySlot = query.get("slot") ?? "";

  const [draft] = useState<BookingDraft | null>(() => (account ? readDraft() : null));
  const [specialtyId, setSpecialtyId] = useState(() => querySpecialty || draft?.specialtyId || "");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [pendingDoctorId, setPendingDoctorId] = useState(
    () => queryDoctor || draft?.doctorId || "",
  );
  const [chosenDoctor, setDoctor] = useState<Doctor | null>(null);
  const [holderToken] = useState(() => getBookingHolderToken());
  const [activeHold, setActiveHold] = useState<{ id: string; expiresAt: string } | null>(null);
  const [date, setDate] = useState(() => queryDate || draft?.date || todayInBookingZone());
  const [slot, setSlot] = useState<string | null>(() => querySlot || draft?.slot || null);
  const [visitType, setVisitType] = useState<"new" | "followup">("new");
  const [reason, setReason] = useState(() => draft?.reason ?? "");
  const [bookingFor, setBookingFor] = useState<"self" | "family">("self");
  const [selectedFamilyId, setSelectedFamilyId] = useState("");
  const [showAddRelative, setShowAddRelative] = useState(false);
  const [relName, setRelName] = useState("");
  const [relDob, setRelDob] = useState("");
  const [relGender, setRelGender] = useState<Gender>("female");
  const [relPhone, setRelPhone] = useState("");
  const [relRelation, setRelRelation] = useState<FamilyRelationship>("parent");

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [waitPeriod, setWaitPeriod] = useState<WaitlistPeriod>("any");
  const [waitNotice, setWaitNotice] = useState<string | null>(null);

  const [createdVisit, setCreatedVisit] = useState<Visit | null>(null);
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
  const familyQuery = useQuery({
    queryKey: ["family-members"],
    queryFn: fetchFamilyMembers,
    enabled: Boolean(account),
    retry: 0,
  });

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

  const addRelativeMutation = useMutation({
    mutationFn: createFamilyMember,
    onSuccess: (created) => {
      setSelectedFamilyId(created.id);
      setBookingFor("family");
      setShowAddRelative(false);
      setRelName("");
      setRelDob("");
      setRelPhone("");
      void queryClient.invalidateQueries({ queryKey: ["family-members"] });
    },
  });

  const waitlistMutation = useMutation({
    mutationFn: () =>
      joinWaitlist({
        doctor_id: doctor?.id ?? "",
        desired_date: date,
        period: waitPeriod,
      }),
    onSuccess: () => {
      setWaitNotice(
        `Đã đăng ký nhận thông báo nếu có lịch trống ngày ${formatDate(`${date}T00:00:00+07:00`)}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["waitlist"] });
    },
    onError: (err: unknown) => {
      setError(describeError(err));
    },
  });

  function clearFeedback(): void {
    setNotice(null);
    setError(null);
    setCreatedVisit(null);
    setWaitNotice(null);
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
          "Vui lòng đưa mã QR hoặc đọc mã này cho lễ tân khi đến khám.",
      );
      setSlot(null);
      setActiveHold(null);
      setReason("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-slot-map"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-available-days"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-directory"] }),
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

  function submitBooking(): void {
    if (!doctor || !slot) return;
    const trimmed = reason.trim();
    const composedReason =
      visitType === "followup" && trimmed && !trimmed.toLowerCase().startsWith("tái khám")
        ? `Tái khám: ${trimmed}`
        : trimmed === ""
          ? visitType === "followup"
            ? "Tái khám theo hẹn"
            : null
          : trimmed;

    clearFeedback();
    bookMutation.mutate({
      doctor_id: doctor.id,
      starts_at: slot,
      reason: composedReason,
      ...(slotMapQuery.data !== undefined ? { holder_token: holderToken } : {}),
      ...(bookingFor === "family" && selectedFamilyId ? { patient_id: selectedFamilyId } : {}),
    });
  }

  const slotsError =
    (slotMapQuery.error ?? slotsQuery.error)
      ? describeError(slotMapQuery.error ?? slotsQuery.error)
      : null;

  const hasOpenSlotsOnDay =
    slotMapQuery.data !== undefined
      ? slotMapQuery.data.some(
          (entry) => entry.state === "available" || (entry.state === "held" && entry.held_by_me),
        )
      : (slotsQuery.data?.length ?? 0) > 0;

  const familyMembers = familyQuery.data ?? [];
  const currentStep = createdVisit ? 3 : doctor && slot ? 2 : 1;

  return (
    <SiteFrame
      account={account}
      page="booking"
      title="Đặt lịch khám"
      subtitle="Chọn chuyên khoa, bác sĩ và khung giờ trống theo thời gian thực (giờ Việt Nam GMT+7)."
    >
      <main className="container booking-page">
        <ol className="booking-stepper" aria-label="Tiến trình đặt lịch">
          <li
            className={`booking-stepper__item${currentStep >= 1 ? " booking-stepper__item--active" : ""}${
              currentStep > 1 ? " booking-stepper__item--done" : ""
            }`}
          >
            <span>1</span> Chọn bác sĩ & giờ khám
          </li>
          <li
            className={`booking-stepper__item${currentStep >= 2 ? " booking-stepper__item--active" : ""}${
              currentStep > 2 ? " booking-stepper__item--done" : ""
            }`}
          >
            <span>2</span> Thông tin & xác nhận
          </li>
          <li
            className={`booking-stepper__item${currentStep >= 3 ? " booking-stepper__item--active" : ""}`}
          >
            <span>3</span> Phiếu khám QR
          </li>
        </ol>

        {createdVisit ? (
          <section className="panel booking-confirmed-panel" aria-label="Phiếu khám điện tử">
            {notice ? <StatusBanner message={notice} /> : null}
            <BookingTicketCard
              headline="Đặt lịch khám thành công!"
              subline="Hãy lưu lại phiếu khám hoặc mở mục Lịch của tôi khi đến quầy lễ tân."
              visitForIcs={createdVisit}
              showVisitsLink
              onBookAnother={() => {
                clearFeedback();
              }}
              data={{
                bookingCode: createdVisit.booking_code ?? "—",
                startsAt: createdVisit.starts_at,
                status: createdVisit.status,
                doctor: createdVisit.doctor,
                consultationFee: createdVisit.consultation_fee ?? doctor?.consultation_fee,
                patientName: createdVisit.patient_name ?? account?.full_name,
                patientRelationship: createdVisit.patient_relationship,
                queueNumber: createdVisit.queue_number,
                currentQueueNumber: createdVisit.current_queue_number,
                aheadInQueue: createdVisit.ahead_in_queue,
                estimatedWaitMinutes: createdVisit.estimated_wait_minutes,
              }}
            />
          </section>
        ) : null}

        <div className="layout">
          <section className="panel" aria-labelledby="choose-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <UserIcon />
                </span>
                <div>
                  <p className="panel__step">Bước 1</p>
                  <h2 id="choose-heading">Chọn bác sĩ và giờ khám</h2>
                  <p className="panel__subtitle">
                    Chọn khung giờ còn trống — hệ thống giữ chỗ tự động trong 5 phút
                  </p>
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
                  releaseCurrentHold();
                  clearFeedback();
                }}
              />
            ) : (
              <div className="booking-picker-prompt">
                <p>
                  Chọn một chuyên khoa hoặc gõ tên bác sĩ ở trên để xem lịch trống, hoặc duyệt{" "}
                  <a href="#/chuyen-gia">danh sách bác sĩ kèm giá khám & đánh giá</a>.
                </p>
              </div>
            )}

            {doctor ? (
              <>
                <DateAvailabilityStrip
                  doctorId={doctor.id}
                  selectedDate={date}
                  onSelectDate={(nextDate) => {
                    setDate(nextDate);
                    setSlot(null);
                    releaseCurrentHold();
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
                      releaseCurrentHold();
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

                {!slotMapQuery.isPending && !slotsQuery.isPending && !hasOpenSlotsOnDay ? (
                  <div className="waitlist-box">
                    <p className="waitlist-box__title">Ngày này bác sĩ không còn khung giờ trống</p>
                    <p className="waitlist-box__desc">
                      Đăng ký nhận thông báo ngay khi có bệnh nhân khác huỷ lịch trong ngày này.
                    </p>
                    {account ? (
                      <div className="waitlist-box__controls">
                        <select
                          aria-label="Buổi mong muốn"
                          value={waitPeriod}
                          onChange={(e) => {
                            setWaitPeriod(e.target.value as WaitlistPeriod);
                          }}
                        >
                          <option value="any">Cả ngày</option>
                          <option value="morning">Buổi sáng</option>
                          <option value="afternoon">Buổi chiều</option>
                        </select>
                        <button
                          type="button"
                          className="button button--ghost button--sm"
                          disabled={waitlistMutation.isPending}
                          onClick={() => {
                            waitlistMutation.mutate();
                          }}
                        >
                          {waitlistMutation.isPending
                            ? "Đang đăng ký…"
                            : "Báo tôi khi có lịch trống"}
                        </button>
                      </div>
                    ) : null}
                    {waitNotice ? <StatusBanner message={waitNotice} /> : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </section>

          <div className="side-column">
            <section className="panel sticky-booking-box" aria-labelledby="confirm-heading">
              <div className="panel__header">
                <div className="panel__title">
                  <span className="panel__icon" aria-hidden="true">
                    <CalendarCheckIcon />
                  </span>
                  <div>
                    <p className="panel__step">Bước 2</p>
                    <h2 id="confirm-heading">Xác nhận lịch khám</h2>
                    <p className="panel__subtitle">
                      {account
                        ? "Kiểm tra thông tin trước khi nhận phiếu khám QR"
                        : "Đăng nhập nhanh ngay tại đây ở bước cuối"}
                    </p>
                  </div>
                </div>
              </div>

              <form
                id="booking-confirm-form"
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
                    setShowAuthModal(true);
                    return;
                  }
                  submitBooking();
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
                        {doctor.consultation_fee
                          ? ` · ${formatMoney(doctor.consultation_fee)}`
                          : ""}
                      </p>
                    ) : null}
                  </div>
                </div>

                {account ? (
                  <div className="booking-for-box">
                    <span className="booking-for-box__label">Người đi khám</span>
                    <div className="segmented-toggle" role="group" aria-label="Đối tượng khám">
                      <button
                        type="button"
                        aria-pressed={bookingFor === "self"}
                        className={`segmented-toggle__btn${
                          bookingFor === "self" ? " segmented-toggle__btn--active" : ""
                        }`}
                        onClick={() => {
                          setBookingFor("self");
                          setSelectedFamilyId("");
                          setShowAddRelative(false);
                        }}
                      >
                        Cho bản thân
                      </button>
                      <button
                        type="button"
                        aria-pressed={bookingFor === "family"}
                        className={`segmented-toggle__btn${
                          bookingFor === "family" ? " segmented-toggle__btn--active" : ""
                        }`}
                        onClick={() => {
                          setBookingFor("family");
                          if (!selectedFamilyId && familyMembers[0]) {
                            setSelectedFamilyId(familyMembers[0].id);
                          }
                        }}
                      >
                        Cho người thân{familyMembers.length > 0 ? ` (${familyMembers.length})` : ""}
                      </button>
                    </div>

                    {bookingFor === "family" ? (
                      <div className="family-picker-box">
                        {familyMembers.length > 0 ? (
                          <label className="field">
                            <span>Chọn hồ sơ người thân</span>
                            <select
                              value={selectedFamilyId}
                              onChange={(e) => {
                                setSelectedFamilyId(e.target.value);
                              }}
                            >
                              {familyMembers.map((member) => (
                                <option key={member.id} value={member.id}>
                                  {member.full_name} ({RELATIONSHIP_LABELS[member.relationship]})
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <p className="family-picker-box__hint">
                            Bạn chưa lưu hồ sơ người thân nào. Thêm nhanh ngay bên dưới:
                          </p>
                        )}

                        <button
                          type="button"
                          className="button button--ghost button--sm"
                          onClick={() => {
                            setShowAddRelative((prev) => !prev);
                          }}
                        >
                          {showAddRelative ? "Ẩn form thêm người thân" : "+ Thêm hồ sơ người thân"}
                        </button>

                        {showAddRelative ? (
                          <div className="inline-relative-form">
                            <label className="field">
                              <span>Họ tên người thân</span>
                              <input
                                type="text"
                                placeholder="Ví dụ: Nguyễn Thị Hoa"
                                value={relName}
                                onChange={(e) => {
                                  setRelName(e.target.value);
                                }}
                              />
                            </label>
                            <div className="field-row">
                              <label className="field">
                                <span>Mối quan hệ</span>
                                <select
                                  value={relRelation}
                                  onChange={(e) => {
                                    setRelRelation(e.target.value as FamilyRelationship);
                                  }}
                                >
                                  <option value="parent">Bố / Mẹ</option>
                                  <option value="child">Con cái</option>
                                  <option value="spouse">Vợ / Chồng</option>
                                  <option value="sibling">Anh / Chị / Em</option>
                                  <option value="other">Người thân khác</option>
                                </select>
                              </label>
                              <label className="field">
                                <span>Giới tính</span>
                                <select
                                  value={relGender}
                                  onChange={(e) => {
                                    setRelGender(e.target.value as Gender);
                                  }}
                                >
                                  <option value="female">Nữ</option>
                                  <option value="male">Nam</option>
                                  <option value="other">Khác</option>
                                </select>
                              </label>
                            </div>
                            <div className="field-row">
                              <label className="field">
                                <span>Ngày sinh</span>
                                <input
                                  type="date"
                                  value={relDob}
                                  onChange={(e) => {
                                    setRelDob(e.target.value);
                                  }}
                                />
                              </label>
                              <label className="field">
                                <span>Số điện thoại</span>
                                <input
                                  type="tel"
                                  placeholder="0912345678"
                                  value={relPhone}
                                  onChange={(e) => {
                                    setRelPhone(e.target.value);
                                  }}
                                />
                              </label>
                            </div>
                            {addRelativeMutation.error ? (
                              <ErrorBanner
                                message={describeError(addRelativeMutation.error).message}
                              />
                            ) : null}
                            <button
                              type="button"
                              className="button button--primary button--sm"
                              disabled={
                                !relName.trim() ||
                                !relDob ||
                                !relPhone.trim() ||
                                addRelativeMutation.isPending
                              }
                              onClick={() => {
                                addRelativeMutation.mutate({
                                  full_name: relName.trim(),
                                  date_of_birth: relDob,
                                  gender: relGender,
                                  phone: relPhone.trim(),
                                  relationship: relRelation,
                                });
                              }}
                            >
                              {addRelativeMutation.isPending ? "Đang lưu…" : "Lưu & chọn người này"}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="booking-for-box">
                  <span className="booking-for-box__label">Loại lượt khám</span>
                  <div className="segmented-toggle" role="group" aria-label="Loại lượt khám">
                    <button
                      type="button"
                      aria-pressed={visitType === "new"}
                      className={`segmented-toggle__btn${
                        visitType === "new" ? " segmented-toggle__btn--active" : ""
                      }`}
                      onClick={() => {
                        setVisitType("new");
                      }}
                    >
                      Khám mới
                    </button>
                    <button
                      type="button"
                      aria-pressed={visitType === "followup"}
                      className={`segmented-toggle__btn${
                        visitType === "followup" ? " segmented-toggle__btn--active" : ""
                      }`}
                      onClick={() => {
                        setVisitType("followup");
                      }}
                    >
                      Tái khám
                    </button>
                  </div>
                </div>

                <div className="reason-chips-wrap">
                  <span className="booking-for-box__label">Gợi ý triệu chứng nhanh</span>
                  <div className="chip-group">
                    {QUICK_REASON_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className={`choice-chip choice-chip--sm${
                          reason.trim() === chip ? " choice-chip--active" : ""
                        }`}
                        onClick={() => {
                          setReason(chip);
                        }}
                      >
                        {chip}
                      </button>
                    ))}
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
                  disabled={
                    !doctor ||
                    !slot ||
                    bookMutation.isPending ||
                    (Boolean(account) && bookingFor === "family" && !selectedFamilyId)
                  }
                >
                  {!account
                    ? "Đăng nhập để đặt lịch"
                    : bookMutation.isPending
                      ? "Đang đặt lịch…"
                      : "Đặt lịch khám"}
                </button>
                <p className="booking-trust-note">
                  Miễn phí đặt chỗ · Đổi/huỷ miễn phí trước giờ khám 2 tiếng.
                </p>
              </form>

              <div className="feedback">
                {notice && !createdVisit ? <StatusBanner message={notice} /> : null}
                {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
              </div>
            </section>
          </div>
        </div>

        {doctor && slot && !createdVisit ? (
          <div className="mobile-sticky-cta" role="region" aria-label="Tóm tắt đặt lịch">
            <div>
              <strong>
                {formatTime(slot)} · {formatDate(slot)}
              </strong>
              <span>
                {doctorLabel(doctor)}
                {doctor.consultation_fee ? ` · ${formatMoney(doctor.consultation_fee)}` : ""}
              </span>
            </div>
            <button
              type="submit"
              form="booking-confirm-form"
              className="button button--primary button--sm"
              disabled={bookMutation.isPending}
            >
              {account ? "Đặt lịch ngay" : "Đăng nhập & đặt"}
            </button>
          </div>
        ) : null}
      </main>

      <InlineAuthModal
        open={showAuthModal}
        slotSummary={
          doctor && slot
            ? `${formatTime(slot)} · ${formatDate(slot)} — ${doctorLabel(doctor)}`
            : "Khung giờ bạn đã chọn"
        }
        onAuthenticated={(signedInAccount) => {
          setShowAuthModal(false);
          if (signedInAccount.role === "patient" && doctor && slot) {
            submitBooking();
          }
        }}
        onClose={() => {
          setShowAuthModal(false);
        }}
      />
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
        <li key={doctor.id} className="doctor-picker-item">
          <button
            type="button"
            className="doctor-card"
            aria-pressed={doctor.id === selectedId}
            onClick={() => {
              onSelect(doctor);
            }}
          >
            <DoctorAvatar
              fullName={doctor.full_name}
              avatarUrl={doctor.avatar_url}
              specialtyName={doctor.specialty.name}
              size="sm"
            />
            <span className="doctor-card__info">
              <span className="doctor-card__name">{doctorLabel(doctor)}</span>
              <span className="doctor-card__meta">
                {doctor.specialty.name}
                {doctor.room ? ` · ${doctor.room}` : ""} · {doctor.slot_minutes} phút mỗi lượt
                {doctor.consultation_fee ? ` · ${formatMoney(doctor.consultation_fee)}` : ""}
              </span>
            </span>
          </button>
          <a
            className="doctor-picker-item__profile"
            href={doctorDetailHref(doctor.id)}
            title={`Xem hồ sơ ${doctorLabel(doctor)}`}
          >
            Hồ sơ
          </a>
        </li>
      ))}
    </ul>
  );
}
