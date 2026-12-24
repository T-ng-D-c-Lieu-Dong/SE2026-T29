import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bookWalkInVisit,
  fetchDoctorSlots,
  fetchDoctors,
  fetchSpecialties,
  searchPatientsAtDesk,
} from "../api/clinic";
import { describeError, type ErrorDescription } from "../api/client";
import { doctorLabel, GENDER_LABELS } from "../labels";
import { todayInBookingZone } from "../time";
import type { Gender, StaffPatientSearchResult, StaffVisit } from "../types";
import { ErrorBanner } from "./Banners";
import { SlotList } from "./SlotList";

interface WalkInBookingModalProps {
  onSuccess: (visit: StaffVisit) => void;
  onClose: () => void;
}

export function WalkInBookingModal({ onSuccess, onClose }: WalkInBookingModalProps): ReactNode {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"search" | "new">("search");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<StaffPatientSearchResult | null>(null);

  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newDob, setNewDob] = useState("");
  const [newGender, setNewGender] = useState<Gender>("male");

  const [specialtyId, setSpecialtyId] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [date, setDate] = useState(() => todayInBookingZone());
  const [slot, setSlot] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [autoCheckIn, setAutoCheckIn] = useState(true);
  const [error, setError] = useState<ErrorDescription | null>(null);

  const searchQuery = useQuery({
    queryKey: ["desk-patient-search", searchTerm.trim()],
    queryFn: () => searchPatientsAtDesk(searchTerm.trim()),
    enabled: mode === "search" && searchTerm.trim().length >= 2,
  });

  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const doctorsQuery = useQuery({
    queryKey: ["doctors", specialtyId],
    queryFn: () => fetchDoctors(specialtyId || undefined),
  });
  const slotsQuery = useQuery({
    queryKey: ["doctor-slots", doctorId, date],
    queryFn: () => fetchDoctorSlots(doctorId, date),
    enabled: doctorId !== "",
  });

  const walkInMutation = useMutation({
    mutationFn: bookWalkInVisit,
    onSuccess: (created) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["staff-visits"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-slots"] }),
      ]);
      onSuccess(created);
    },
    onError: (err: unknown) => {
      setError(describeError(err));
    },
  });

  const canSubmit =
    doctorId !== "" &&
    slot !== null &&
    (mode === "search"
      ? selectedPatient !== null
      : newName.trim() !== "" && newPhone.trim() !== "" && newDob !== "");

  return (
    <div
      className="dialog-overlay"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div
        className="dialog dialog--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="walkin-title"
      >
        <div className="dialog__title-row">
          <h2 id="walkin-title">Đặt lịch tại quầy (Walk-in)</h2>
          <button type="button" className="button button--ghost button--sm" onClick={onClose}>
            Đóng
          </button>
        </div>

        <div className="filter-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "search"}
            className={`filter-tab${mode === "search" ? " filter-tab--active" : ""}`}
            onClick={() => {
              setMode("search");
              setError(null);
            }}
          >
            Tìm bệnh nhân cũ
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "new"}
            className={`filter-tab${mode === "new" ? " filter-tab--active" : ""}`}
            onClick={() => {
              setMode("new");
              setSelectedPatient(null);
              setError(null);
            }}
          >
            Tạo bệnh nhân mới
          </button>
        </div>

        <form
          className="booking-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!slot || !doctorId) return;
            setError(null);
            walkInMutation.mutate({
              ...(mode === "search" && selectedPatient
                ? { patient_id: selectedPatient.id }
                : {
                    new_patient: {
                      full_name: newName.trim(),
                      phone: newPhone.trim(),
                      date_of_birth: newDob,
                      gender: newGender,
                    },
                  }),
              doctor_id: doctorId,
              starts_at: slot,
              reason: reason.trim() || null,
              auto_check_in: autoCheckIn,
            });
          }}
        >
          {mode === "search" ? (
            <div className="booking-form">
              <label className="field">
                <span>Tìm theo SĐT hoặc họ tên</span>
                <input
                  type="search"
                  placeholder="Nhập tối thiểu 2 ký tự…"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setSelectedPatient(null);
                  }}
                />
              </label>
              {searchQuery.data && searchQuery.data.length > 0 ? (
                <ul className="doctor-list">
                  {searchQuery.data.map((patient) => (
                    <li key={patient.id}>
                      <button
                        type="button"
                        className="doctor-card"
                        aria-pressed={selectedPatient?.id === patient.id}
                        onClick={() => {
                          setSelectedPatient(patient);
                        }}
                      >
                        <span className="doctor-card__name">{patient.full_name}</span>
                        <span className="doctor-card__meta">
                          {patient.phone} · {GENDER_LABELS[patient.gender]} ·{" "}
                          {patient.date_of_birth}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <div className="booking-form">
              <div className="field-row">
                <label className="field">
                  <span>Họ và tên</span>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                    }}
                  />
                </label>
                <label className="field">
                  <span>Số điện thoại</span>
                  <input
                    type="tel"
                    required
                    value={newPhone}
                    onChange={(e) => {
                      setNewPhone(e.target.value);
                    }}
                  />
                </label>
              </div>
              <div className="field-row">
                <label className="field">
                  <span>Ngày sinh</span>
                  <input
                    type="date"
                    required
                    value={newDob}
                    onChange={(e) => {
                      setNewDob(e.target.value);
                    }}
                  />
                </label>
                <label className="field">
                  <span>Giới tính</span>
                  <select
                    value={newGender}
                    onChange={(e) => {
                      setNewGender(e.target.value as Gender);
                    }}
                  >
                    <option value="male">Nam</option>
                    <option value="female">Nữ</option>
                    <option value="other">Khác</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          <div className="field-row">
            <label className="field">
              <span>Chuyên khoa</span>
              <select
                value={specialtyId}
                onChange={(e) => {
                  setSpecialtyId(e.target.value);
                  setDoctorId("");
                  setSlot(null);
                }}
              >
                <option value="">Tất cả chuyên khoa</option>
                {specialtiesQuery.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Bác sĩ</span>
              <select
                value={doctorId}
                required
                onChange={(e) => {
                  setDoctorId(e.target.value);
                  setSlot(null);
                }}
              >
                <option value="">— Chọn bác sĩ —</option>
                {doctorsQuery.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {doctorLabel(d)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field field--inline">
            <span>Ngày khám</span>
            <input
              type="date"
              value={date}
              min={todayInBookingZone()}
              onChange={(e) => {
                setDate(e.target.value);
                setSlot(null);
              }}
            />
          </label>

          {doctorId ? (
            <SlotList
              slots={slotsQuery.data}
              isLoading={slotsQuery.isPending}
              error={slotsQuery.error ? describeError(slotsQuery.error) : null}
              selectedSlot={slot}
              disabled={walkInMutation.isPending}
              onSelect={setSlot}
              onRetry={() => {
                void slotsQuery.refetch();
              }}
            />
          ) : null}

          <label className="field">
            <span>Lý do khám (không bắt buộc)</span>
            <input
              type="text"
              maxLength={500}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </label>

          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={autoCheckIn}
              onChange={(e) => {
                setAutoCheckIn(e.target.checked);
              }}
            />
            <span>Check-in ngay lập tức (cấp số thứ tự nếu khám hôm nay)</span>
          </label>

          {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

          <div className="dialog__actions">
            <button type="button" className="button button--ghost" onClick={onClose}>
              Huỷ
            </button>
            <button
              type="submit"
              className="button button--primary"
              disabled={!canSubmit || walkInMutation.isPending}
            >
              {walkInMutation.isPending ? "Đang tạo…" : "Xác nhận đặt lịch"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
