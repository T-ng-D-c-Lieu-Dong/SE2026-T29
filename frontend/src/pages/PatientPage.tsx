import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bookVisit,
  cancelVisit,
  fetchDoctorSlots,
  fetchDoctors,
  fetchSpecialties,
  listVisits,
} from "../api/clinic";
import { ConflictError, describeError, type ErrorDescription } from "../api/client";
import { ErrorBanner, StatusBanner } from "../components/Banners";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MyPrescriptionDialog } from "../components/MyPrescriptionDialog";
import {
  CalendarCheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardListIcon,
  ClockIcon,
  InboxIcon,
  UserIcon,
} from "../components/Icons";
import { PageFrame } from "../components/PageFrame";
import { SlotList } from "../components/SlotList";
import { StatusBadge } from "../components/StatusBadge";
import { doctorLabel, PRESCRIPTION_STATUS_LABELS } from "../labels";
import { formatDate, formatDateTime, formatTime, todayInBookingZone } from "../time";
import type { Account, Doctor, Visit } from "../types";

const PAGE_SIZE = 10;

export function PatientPage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [specialtyId, setSpecialtyId] = useState("");
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [date, setDate] = useState(() => todayInBookingZone());
  const [slot, setSlot] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Visit | null>(null);
  const [prescriptionVisit, setPrescriptionVisit] = useState<Visit | null>(null);
  const [page, setPage] = useState(0);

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
  const visitsQuery = useQuery({
    queryKey: ["visits", page],
    queryFn: () => listVisits(PAGE_SIZE, page * PAGE_SIZE),
  });

  function clearFeedback(): void {
    setNotice(null);
    setError(null);
  }

  async function refresh(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
      queryClient.invalidateQueries({ queryKey: ["visits"] }),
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
      setSlot(null);
      setReason("");
      setPage(0);
      void refresh();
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

  const cancelMutation = useMutation({
    mutationFn: cancelVisit,
    onSuccess: () => {
      setError(null);
      setNotice("Đã huỷ lịch khám.");
      setCancelTarget(null);
      void refresh();
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(describeError(mutationError));
      setCancelTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["visits"] });
    },
  });

  const slotsError = slotsQuery.error ? describeError(slotsQuery.error) : null;

  return (
    <PageFrame
      title={`Xin chào, ${account.full_name}`}
      subtitle="Chọn chuyên khoa, bác sĩ và giờ khám. Giờ hiển thị theo giờ Việt Nam (GMT+7)."
      account={account}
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
              {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
            </div>
          </section>

          <section className="panel panel--appointments" aria-labelledby="visits-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <ClipboardListIcon />
                </span>
                <div>
                  <h2 id="visits-heading">Lịch khám của tôi</h2>
                  <p className="panel__subtitle">Lịch mới nhất ở trên cùng</p>
                </div>
              </div>
            </div>
            <MyVisits
              visits={visitsQuery.data?.items}
              total={visitsQuery.data?.total ?? 0}
              isLoading={visitsQuery.isPending}
              error={visitsQuery.error ? describeError(visitsQuery.error) : null}
              page={page}
              onPageChange={setPage}
              onRequestCancel={(visit) => {
                clearFeedback();
                setCancelTarget(visit);
              }}
              onViewPrescription={setPrescriptionVisit}
              onRetry={() => {
                void visitsQuery.refetch();
              }}
            />
          </section>
        </div>
      </main>

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Huỷ lịch khám này?"
        description={
          cancelTarget ? (
            <>
              Lịch với <strong>{doctorLabel(cancelTarget.doctor)}</strong> lúc{" "}
              <strong>{formatDateTime(cancelTarget.starts_at)}</strong> sẽ bị huỷ và giờ khám được
              trả lại cho người khác.
            </>
          ) : null
        }
        confirmLabel="Xác nhận huỷ"
        pendingLabel="Đang huỷ…"
        isPending={cancelMutation.isPending}
        onConfirm={() => {
          if (cancelTarget) {
            cancelMutation.mutate(cancelTarget.id);
          }
        }}
        onCancel={() => {
          setCancelTarget(null);
        }}
      />
      {prescriptionVisit ? (
        <MyPrescriptionDialog
          visit={prescriptionVisit}
          onClose={() => {
            setPrescriptionVisit(null);
          }}
        />
      ) : null}
    </PageFrame>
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

interface MyVisitsProps {
  visits: Visit[] | undefined;
  total: number;
  isLoading: boolean;
  error: ErrorDescription | null;
  page: number;
  onPageChange: (page: number) => void;
  onRequestCancel: (visit: Visit) => void;
  onViewPrescription: (visit: Visit) => void;
  onRetry: () => void;
}

function MyVisits({
  visits,
  total,
  isLoading,
  error,
  page,
  onPageChange,
  onRequestCancel,
  onViewPrescription,
  onRetry,
}: MyVisitsProps): ReactNode {
  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải lịch khám…
      </p>
    );
  }
  if (error) {
    return <ErrorBanner message={error.message} traceId={error.traceId} onRetry={onRetry} />;
  }
  if (!visits || visits.length === 0) {
    return (
      <div className="empty">
        <span className="empty__icon" aria-hidden="true">
          <InboxIcon />
        </span>
        <p className="empty__title">Bạn chưa có lịch khám nào.</p>
        <p className="empty__hint">Lịch bạn đặt sẽ hiện ở đây cùng mã lịch.</p>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="appointment-list">
      <table className="table">
        <caption className="sr-only">Lịch khám của tôi</caption>
        <thead>
          <tr>
            <th scope="col">Thời gian</th>
            <th scope="col">Bác sĩ</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">
              <span className="sr-only">Thao tác</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visits.map((visit) => (
            <tr key={visit.id} className={`appointment-row appointment-row--${visit.status}`}>
              <td data-label="Thời gian">
                <span className="cell-time">{formatTime(visit.starts_at)}</span>
                <span className="cell-date"> · {formatDate(visit.starts_at)}</span>
                {visit.booking_code ? (
                  <span className="cell-meta">
                    Mã lịch <code className="booking-code">{visit.booking_code}</code>
                  </span>
                ) : null}
              </td>
              <td data-label="Bác sĩ">
                <span className="cell-strong">{doctorLabel(visit.doctor)}</span>
                <span className="cell-meta">
                  {visit.doctor.specialty_name}
                  {visit.doctor.room ? ` · ${visit.doctor.room}` : ""}
                </span>
              </td>
              <td data-label="Trạng thái">
                <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                {visit.status === "cancelled" && visit.cancel_reason ? (
                  <span className="cell-meta">Lý do: {visit.cancel_reason}</span>
                ) : null}
                {visit.prescription_status ? (
                  <span className="cell-meta">
                    {PRESCRIPTION_STATUS_LABELS[visit.prescription_status]}
                  </span>
                ) : null}
              </td>
              <td className="table__actions">
                {visit.cancellable_until ? (
                  <div className="cancel-cell">
                    <button
                      type="button"
                      className="button button--danger-ghost"
                      aria-label={`Huỷ lịch khám lúc ${formatDateTime(visit.starts_at)}`}
                      onClick={() => {
                        onRequestCancel(visit);
                      }}
                    >
                      Huỷ lịch
                    </button>
                    <span className="cell-meta">
                      Huỷ được đến {formatDateTime(visit.cancellable_until)}
                    </span>
                  </div>
                ) : null}
                {visit.prescription_status ? (
                  <button
                    type="button"
                    className="button button--ghost"
                    aria-label={`Xem đơn thuốc lần khám ${formatDateTime(visit.starts_at)}`}
                    onClick={() => {
                      onViewPrescription(visit);
                    }}
                  >
                    Xem đơn thuốc
                  </button>
                ) : null}
                {visit.status === "booked" && !visit.cancellable_until ? (
                  // Say why there is no button: the patient would otherwise look for it.
                  <span className="cell-meta cancel-closed">
                    Đã quá hạn huỷ. Gọi phòng khám nếu không đến được.
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {total > PAGE_SIZE ? (
        <nav className="pagination" aria-label="Phân trang lịch khám">
          <button
            type="button"
            className="button button--ghost"
            disabled={page === 0}
            onClick={() => {
              onPageChange(page - 1);
            }}
          >
            <ChevronLeftIcon />
            Trang trước
          </button>
          <span className="pagination__status">
            Trang {page + 1}/{totalPages} · {total} lịch
          </span>
          <button
            type="button"
            className="button button--ghost"
            disabled={page + 1 >= totalPages}
            onClick={() => {
              onPageChange(page + 1);
            }}
          >
            Trang sau
            <ChevronRightIcon />
          </button>
        </nav>
      ) : null}
    </div>
  );
}
