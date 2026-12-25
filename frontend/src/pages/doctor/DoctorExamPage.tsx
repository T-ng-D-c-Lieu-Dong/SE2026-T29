import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { advanceVisit, fetchDoctorSlots, fetchStaffVisit } from "../../api/clinic";
import { describeError, type ErrorDescription } from "../../api/client";
import { bookDoctorFollowUp } from "../../api/doctor";
import {
  fetchDoctorPatientHistory,
  fetchStaffMedicalRecord,
  saveMedicalRecord,
  updateClinicalProfile,
} from "../../api/medicalRecords";
import { fetchVisitPrescription } from "../../api/prescriptions";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { DateAvailabilityStrip } from "../../components/DateAvailabilityStrip";
import { PrescriptionDialog } from "../../components/PrescriptionDialog";
import { SlotList } from "../../components/SlotList";
import { StatusBadge } from "../../components/StatusBadge";
import { goTo } from "../../hashRoute";
import { formatMoney, GENDER_LABELS, PRESCRIPTION_STATUS_LABELS } from "../../labels";
import { addDays, ageOn, formatDate, formatDateTime, todayInBookingZone } from "../../time";
import type { Account, MedicalRecord, Prescription, StaffVisit, Vitals } from "../../types";
import { DoctorLayout } from "./DoctorLayout";

interface DoctorExamPageProps {
  account: Account;
  appointmentId: string;
}

export function DoctorExamPage({ account, appointmentId }: DoctorExamPageProps): ReactNode {
  const queryClient = useQueryClient();

  const visitQuery = useQuery({
    queryKey: ["staff-visit-detail", appointmentId],
    queryFn: () => fetchStaffVisit(appointmentId),
  });
  const visit: StaffVisit | null = visitQuery.data ?? null;

  const recordQuery = useQuery({
    queryKey: ["staff-medical-record", appointmentId],
    queryFn: () => fetchStaffMedicalRecord(appointmentId),
  });

  const rxQuery = useQuery({
    queryKey: ["visit-prescription", appointmentId],
    queryFn: () => fetchVisitPrescription(appointmentId),
    enabled: Boolean(visit?.prescription_status),
    retry: 0,
  });

  const patientId = visit?.patient?.id ?? null;
  const historyQuery = useQuery({
    queryKey: ["doctor-patient-history", patientId],
    queryFn: () => fetchDoctorPatientHistory(patientId ?? ""),
    enabled: Boolean(patientId),
  });

  if (visitQuery.isPending || recordQuery.isPending) {
    return (
      <DoctorLayout
        account={account}
        section="queue"
        title="Khám bệnh"
        subtitle="Đang tải hồ sơ ca khám…"
      >
        <main className="container layout layout--single">
          <p className="loading" role="status">
            Đang tải thông tin ca khám…
          </p>
        </main>
      </DoctorLayout>
    );
  }

  if (visitQuery.error) {
    return (
      <DoctorLayout
        account={account}
        section="queue"
        title="Hồ sơ khám bệnh"
        subtitle="Không tải được ca khám"
      >
        <main className="container layout layout--single">
          <ErrorBanner
            message={describeError(visitQuery.error).message}
            onRetry={() => {
              void visitQuery.refetch();
            }}
          />
        </main>
      </DoctorLayout>
    );
  }

  return (
    <DoctorLayout
      account={account}
      section="queue"
      title={visit?.patient ? `Khám: ${visit.patient.full_name}` : "Hồ sơ khám bệnh"}
      subtitle={
        visit
          ? `${formatDateTime(visit.starts_at)}${visit.queue_number ? ` · STT #${visit.queue_number}` : ""}`
          : "Chi tiết ca khám"
      }
    >
      <ExamWorkspace
        key={`${appointmentId}-${recordQuery.data?.updated_at ?? "new"}`}
        appointmentId={appointmentId}
        visit={visit}
        initialRecord={recordQuery.data ?? null}
        prescription={rxQuery.data ?? null}
        history={historyQuery.data ?? null}
        onChanged={() => {
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["staff-visits"] }),
            queryClient.invalidateQueries({ queryKey: ["staff-visit-detail", appointmentId] }),
            queryClient.invalidateQueries({ queryKey: ["staff-medical-record", appointmentId] }),
            queryClient.invalidateQueries({ queryKey: ["visit-prescription", appointmentId] }),
            queryClient.invalidateQueries({ queryKey: ["doctor-patient-history"] }),
          ]);
        }}
      />
    </DoctorLayout>
  );
}

interface ExamWorkspaceProps {
  appointmentId: string;
  visit: StaffVisit | null;
  initialRecord: MedicalRecord | null;
  prescription: Prescription | null;
  history: Awaited<ReturnType<typeof fetchDoctorPatientHistory>> | null;
  onChanged: () => void;
}

function ExamWorkspace({
  appointmentId,
  visit,
  initialRecord,
  prescription,
  history,
  onChanged,
}: ExamWorkspaceProps): ReactNode {
  const initialVitals: Vitals = initialRecord?.vitals ?? {};
  const [chiefComplaint, setChiefComplaint] = useState(
    initialRecord?.chief_complaint ?? visit?.reason ?? "",
  );
  const [bloodPressure, setBloodPressure] = useState(initialVitals.blood_pressure ?? "");
  const [heartRate, setHeartRate] = useState(
    initialVitals.heart_rate !== undefined && initialVitals.heart_rate !== null
      ? String(initialVitals.heart_rate)
      : "",
  );
  const [temperature, setTemperature] = useState(
    initialVitals.temperature !== undefined && initialVitals.temperature !== null
      ? String(initialVitals.temperature)
      : "",
  );
  const [weightKg, setWeightKg] = useState(
    initialVitals.weight_kg !== undefined && initialVitals.weight_kg !== null
      ? String(initialVitals.weight_kg)
      : "",
  );
  const [heightCm, setHeightCm] = useState(
    initialVitals.height_cm !== undefined && initialVitals.height_cm !== null
      ? String(initialVitals.height_cm)
      : "",
  );
  const [spo2, setSpo2] = useState(
    initialVitals.spo2 !== undefined && initialVitals.spo2 !== null
      ? String(initialVitals.spo2)
      : "",
  );
  const [clinicalNotes, setClinicalNotes] = useState(initialRecord?.clinical_notes ?? "");
  const [diagnosis, setDiagnosis] = useState(initialRecord?.diagnosis ?? "");
  const [treatmentPlan, setTreatmentPlan] = useState(initialRecord?.treatment_plan ?? "");
  const [followUpDate, setFollowUpDate] = useState(initialRecord?.follow_up_date ?? "");

  const [editingClinical, setEditingClinical] = useState(false);
  const [allergies, setAllergies] = useState(
    history?.patient.allergies ?? visit?.patient?.allergies ?? "",
  );
  const [chronicConditions, setChronicConditions] = useState(
    history?.patient.chronic_conditions ?? visit?.patient?.chronic_conditions ?? "",
  );

  const [showRxDialog, setShowRxDialog] = useState(false);
  const [showFollowUpDialog, setShowFollowUpDialog] = useState(false);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);

  function buildPayload() {
    const vitals: Vitals = {};
    if (bloodPressure.trim()) vitals.blood_pressure = bloodPressure.trim();
    if (heartRate.trim()) vitals.heart_rate = Number(heartRate);
    if (temperature.trim()) vitals.temperature = Number(temperature);
    if (weightKg.trim()) vitals.weight_kg = Number(weightKg);
    if (heightCm.trim()) vitals.height_cm = Number(heightCm);
    if (spo2.trim()) vitals.spo2 = Number(spo2);
    return {
      chief_complaint: chiefComplaint.trim() || null,
      vitals: Object.keys(vitals).length > 0 ? vitals : null,
      clinical_notes: clinicalNotes.trim() || null,
      diagnosis: diagnosis.trim() || null,
      treatment_plan: treatmentPlan.trim() || null,
      follow_up_date: followUpDate || null,
    };
  }

  const saveMutation = useMutation({
    mutationFn: () => saveMedicalRecord(appointmentId, buildPayload()),
    onSuccess: () => {
      setError(null);
      setNotice("Đã lưu hồ sơ khám bệnh.");
      onChanged();
    },
    onError: (err: unknown) => {
      setNotice(null);
      setError(describeError(err));
    },
  });

  const clinicalMutation = useMutation({
    mutationFn: () =>
      updateClinicalProfile(visit?.patient?.id ?? "", {
        allergies: allergies.trim() || null,
        chronic_conditions: chronicConditions.trim() || null,
      }),
    onSuccess: () => {
      setEditingClinical(false);
      setError(null);
      setNotice("Đã cập nhật tiền sử dị ứng & bệnh nền.");
      onChanged();
    },
    onError: (err: unknown) => {
      setNotice(null);
      setError(describeError(err));
    },
  });

  const completeMutation = useMutation({
    mutationFn: async () => {
      await saveMedicalRecord(appointmentId, buildPayload());
      return advanceVisit(appointmentId, "complete");
    },
    onSuccess: () => {
      setConfirmComplete(false);
      onChanged();
      goTo("#/kham-benh");
    },
    onError: (err: unknown) => {
      setConfirmComplete(false);
      setError(describeError(err));
    },
  });

  const patient = visit?.patient;
  const displayAllergies = allergies.trim() || history?.patient.allergies || patient?.allergies;
  const displayChronic =
    chronicConditions.trim() || history?.patient.chronic_conditions || patient?.chronic_conditions;
  const pastVisits = (history?.visits ?? []).filter(
    (item) => item.appointment_id !== appointmentId,
  );

  return (
    <main className="container layout">
      <div className="side-column">
        <section className="panel" aria-label="Thông tin bệnh nhân">
          <div className="dialog__title-row">
            <h2>Thông tin bệnh nhân</h2>
            {visit ? <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} /> : null}
          </div>
          {patient ? (
            <dl className="detail-grid">
              <div>
                <dt>Họ và tên</dt>
                <dd>{patient.full_name}</dd>
              </div>
              <div>
                <dt>Tuổi / Giới tính</dt>
                <dd>
                  {ageOn(patient.date_of_birth)} tuổi · {GENDER_LABELS[patient.gender]}
                </dd>
              </div>
              <div>
                <dt>Lý do khám ban đầu</dt>
                <dd>{visit?.reason ?? "Không ghi"}</dd>
              </div>
              <div>
                <dt>Mã lịch / Nguồn</dt>
                <dd>
                  <code className="booking-code">{visit?.booking_code ?? "—"}</code> ·{" "}
                  {visit?.booking_source === "walk_in" ? "Tại quầy" : "Online"}
                </dd>
              </div>
            </dl>
          ) : null}

          {displayAllergies || displayChronic ? (
            <div className="allergy-banner" role="alert">
              <strong>Cảnh báo lâm sàng:</strong>
              {displayAllergies ? <div>Dị ứng: {displayAllergies}</div> : null}
              {displayChronic ? <div>Bệnh nền: {displayChronic}</div> : null}
            </div>
          ) : null}

          {patient?.id ? (
            <div className="clinical-edit">
              {!editingClinical ? (
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  onClick={() => {
                    setEditingClinical(true);
                  }}
                >
                  Cập nhật dị ứng / bệnh nền
                </button>
              ) : (
                <div className="booking-form">
                  <label className="field">
                    <span>Tiền sử dị ứng</span>
                    <input
                      type="text"
                      value={allergies}
                      placeholder="Ví dụ: Penicillin, hải sản"
                      onChange={(e) => {
                        setAllergies(e.target.value);
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Bệnh nền</span>
                    <input
                      type="text"
                      value={chronicConditions}
                      placeholder="Ví dụ: Tăng huyết áp, tiểu đường"
                      onChange={(e) => {
                        setChronicConditions(e.target.value);
                      }}
                    />
                  </label>
                  <div className="date-strip__nav">
                    <button
                      type="button"
                      className="button button--primary button--sm"
                      disabled={clinicalMutation.isPending}
                      onClick={() => {
                        clinicalMutation.mutate();
                      }}
                    >
                      Lưu tiền sử
                    </button>
                    <button
                      type="button"
                      className="button button--ghost button--sm"
                      onClick={() => {
                        setEditingClinical(false);
                      }}
                    >
                      Huỷ
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>

        <section className="panel" aria-label="Lịch sử khám trước đó">
          <h2>Lịch sử khám ({pastVisits.length})</h2>
          {pastVisits.length === 0 ? (
            <p className="empty__hint">Chưa có lần khám hoàn tất nào trước đây.</p>
          ) : (
            <div className="history-list">
              {pastVisits.map((item) => (
                <details key={item.appointment_id} className="history-item">
                  <summary className="history-item__head">
                    <strong>{formatDate(item.starts_at)}</strong>
                    <span>
                      {item.specialty_name} ·{" "}
                      {item.medical_record?.diagnosis ?? "Chưa ghi chẩn đoán"}
                    </span>
                  </summary>
                  <div className="history-item__body">
                    {item.medical_record?.vitals ? (
                      <p className="cell-meta">
                        Sinh hiệu:{" "}
                        {[
                          item.medical_record.vitals.blood_pressure
                            ? `HA ${item.medical_record.vitals.blood_pressure}`
                            : null,
                          item.medical_record.vitals.heart_rate
                            ? `Mạch ${item.medical_record.vitals.heart_rate}`
                            : null,
                          item.medical_record.vitals.temperature
                            ? `Nhiệt ${item.medical_record.vitals.temperature}°C`
                            : null,
                          item.medical_record.vitals.spo2
                            ? `SpO2 ${item.medical_record.vitals.spo2}%`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                    {item.medical_record?.clinical_notes ? (
                      <p className="cell-meta">
                        Ghi chú lâm sàng: {item.medical_record.clinical_notes}
                      </p>
                    ) : null}
                    {item.medical_record?.treatment_plan ? (
                      <p className="cell-meta">
                        Hướng điều trị: {item.medical_record.treatment_plan}
                      </p>
                    ) : null}
                    {item.prescription ? (
                      <div className="history-rx">
                        <strong>Đơn thuốc:</strong>
                        <ul>
                          {item.prescription.items.map((med) => (
                            <li key={med.medicine_id}>
                              {med.name} {med.strength ?? ""} × {med.quantity} {med.unit}
                              {med.usage ? ` (${med.usage})` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="panel" aria-label="Phiếu khám bệnh">
        <div className="panel__header panel__header--wrap">
          <div>
            <h2>Hồ sơ khám (EMR)</h2>
            <p className="panel__subtitle">
              Nhập sinh hiệu, ghi chú lâm sàng, chẩn đoán &amp; đơn thuốc
            </p>
          </div>
          <div className="date-strip__nav">
            <button
              type="button"
              className="button button--ghost button--sm"
              onClick={() => {
                setShowRxDialog(true);
              }}
            >
              {prescription ? "Sửa / Xem đơn thuốc" : "Kê đơn thuốc"}
            </button>
            {visit ? (
              <button
                type="button"
                className="button button--ghost button--sm"
                onClick={() => {
                  setShowFollowUpDialog(true);
                }}
              >
                Đặt lịch tái khám
              </button>
            ) : null}
            <a className="button button--ghost button--sm" href="#/kham-benh">
              Quay lại hàng đợi
            </a>
          </div>
        </div>

        {prescription ? (
          <div className="detail-note">
            <div className="dialog__title-row">
              <strong>
                Đơn thuốc hiện tại ({PRESCRIPTION_STATUS_LABELS[prescription.status]})
              </strong>
              <span>Tổng: {formatMoney(prescription.total)}</span>
            </div>
            <ul className="rx-summary-list">
              {prescription.items.map((med) => (
                <li key={med.medicine_id}>
                  {med.name} {med.strength ?? ""} — {med.quantity} {med.unit}
                  {med.usage ? ` · ${med.usage}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <form
          className="booking-form"
          onSubmit={(event) => {
            event.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="vitals-grid">
            <label className="field">
              <span>Huyết áp (mmHg)</span>
              <input
                type="text"
                placeholder="120/80"
                value={bloodPressure}
                onChange={(e) => {
                  setBloodPressure(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Nhịp tim (lần/phút)</span>
              <input
                type="number"
                min={20}
                max={250}
                value={heartRate}
                onChange={(e) => {
                  setHeartRate(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Nhiệt độ (°C)</span>
              <input
                type="number"
                step="0.1"
                min={30}
                max={45}
                value={temperature}
                onChange={(e) => {
                  setTemperature(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>SpO2 (%)</span>
              <input
                type="number"
                min={50}
                max={100}
                value={spo2}
                onChange={(e) => {
                  setSpo2(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Cân nặng (kg)</span>
              <input
                type="number"
                step="0.1"
                min={1}
                max={500}
                value={weightKg}
                onChange={(e) => {
                  setWeightKg(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Chiều cao (cm)</span>
              <input
                type="number"
                step="0.1"
                min={10}
                max={300}
                value={heightCm}
                onChange={(e) => {
                  setHeightCm(e.target.value);
                }}
              />
            </label>
          </div>

          <label className="field">
            <span>Triệu chứng chính</span>
            <textarea
              rows={2}
              value={chiefComplaint}
              onChange={(e) => {
                setChiefComplaint(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Ghi chú khám lâm sàng</span>
            <textarea
              rows={3}
              value={clinicalNotes}
              onChange={(e) => {
                setClinicalNotes(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Chẩn đoán</span>
            <textarea
              rows={2}
              value={diagnosis}
              onChange={(e) => {
                setDiagnosis(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Hướng điều trị / Dặn dò</span>
            <textarea
              rows={2}
              value={treatmentPlan}
              onChange={(e) => {
                setTreatmentPlan(e.target.value);
              }}
            />
          </label>
          <label className="field field--inline">
            <span>Ngày hẹn tái khám dự kiến</span>
            <input
              type="date"
              value={followUpDate}
              onChange={(e) => {
                setFollowUpDate(e.target.value);
              }}
            />
          </label>

          {notice ? <StatusBanner message={notice} /> : null}
          {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

          <div className="dialog__actions">
            <button
              type="submit"
              className="button button--ghost"
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? "Đang lưu…" : "Lưu nháp hồ sơ"}
            </button>
            {visit?.status === "in_progress" ? (
              <button
                type="button"
                className="button button--primary"
                disabled={completeMutation.isPending}
                onClick={() => {
                  if (!diagnosis.trim()) {
                    setConfirmComplete(true);
                  } else {
                    completeMutation.mutate();
                  }
                }}
              >
                {completeMutation.isPending ? "Đang hoàn tất…" : "Hoàn tất lượt khám"}
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={confirmComplete}
        title="Hoàn tất khi chưa nhập chẩn đoán?"
        description="Bạn chưa nhập chẩn đoán cho lượt khám này. Bạn vẫn muốn hoàn tất lượt khám?"
        confirmLabel="Hoàn tất lượt khám"
        pendingLabel="Đang hoàn tất…"
        isPending={completeMutation.isPending}
        onConfirm={() => {
          completeMutation.mutate();
        }}
        onCancel={() => {
          setConfirmComplete(false);
        }}
      />

      {showRxDialog && visit ? (
        <PrescriptionDialog
          visit={visit}
          defaultDiagnosis={diagnosis}
          defaultAdvice={treatmentPlan}
          onSaved={() => {
            setShowRxDialog(false);
            setNotice("Đã lưu đơn thuốc.");
            onChanged();
          }}
          onClose={() => {
            setShowRxDialog(false);
          }}
        />
      ) : null}

      {showFollowUpDialog && visit ? (
        <FollowUpModal
          visit={visit}
          defaultDate={followUpDate || addDays(todayInBookingZone(), 7)}
          onSuccess={(created) => {
            setShowFollowUpDialog(false);
            setError(null);
            setNotice(
              `Đã đặt lịch tái khám lúc ${formatDateTime(created.starts_at)} (Mã: ${
                created.booking_code ?? "—"
              }).`,
            );
            onChanged();
          }}
          onClose={() => {
            setShowFollowUpDialog(false);
          }}
        />
      ) : null}
    </main>
  );
}

function FollowUpModal({
  visit,
  defaultDate,
  onSuccess,
  onClose,
}: {
  visit: StaffVisit;
  defaultDate: string;
  onSuccess: (created: StaffVisit) => void;
  onClose: () => void;
}): ReactNode {
  const [date, setDate] = useState(defaultDate);
  const [slot, setSlot] = useState<string | null>(null);
  const [reason, setReason] = useState("Tái khám theo hẹn bác sĩ");
  const [error, setError] = useState<ErrorDescription | null>(null);

  const slotsQuery = useQuery({
    queryKey: ["doctor-slots", visit.doctor.id, date],
    queryFn: () => fetchDoctorSlots(visit.doctor.id, date),
  });

  const mutation = useMutation({
    mutationFn: () =>
      bookDoctorFollowUp(visit.id, { starts_at: slot ?? "", reason: reason.trim() || null }),
    onSuccess,
    onError: (err: unknown) => {
      setError(describeError(err));
    },
  });

  return (
    <div className="dialog-overlay">
      <div className="dialog dialog--wide" role="dialog" aria-modal="true">
        <div className="dialog__title-row">
          <h2>Đặt lịch tái khám cho {visit.patient?.full_name ?? "bệnh nhân"}</h2>
          <button type="button" className="button button--ghost button--sm" onClick={onClose}>
            Đóng
          </button>
        </div>

        <DateAvailabilityStrip
          doctorId={visit.doctor.id}
          selectedDate={date}
          onSelectDate={(next) => {
            setDate(next);
            setSlot(null);
            setError(null);
          }}
        />

        <label className="field field--inline">
          <span>Ngày tái khám</span>
          <input
            type="date"
            value={date}
            min={todayInBookingZone()}
            onChange={(e) => {
              setDate(e.target.value);
              setSlot(null);
              setError(null);
            }}
          />
        </label>

        <SlotList
          slots={slotsQuery.data}
          isLoading={slotsQuery.isPending}
          error={slotsQuery.error ? describeError(slotsQuery.error) : null}
          selectedSlot={slot}
          disabled={mutation.isPending}
          onSelect={setSlot}
          onRetry={() => {
            void slotsQuery.refetch();
          }}
        />

        <label className="field">
          <span>Ghi chú tái khám</span>
          <input
            type="text"
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
            }}
          />
        </label>

        {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

        <div className="dialog__actions">
          <button type="button" className="button button--ghost" onClick={onClose}>
            Huỷ
          </button>
          <button
            type="button"
            className="button button--primary"
            disabled={!slot || mutation.isPending}
            onClick={() => {
              if (slot) mutation.mutate();
            }}
          >
            {mutation.isPending ? "Đang đặt…" : "Xác nhận lịch tái khám"}
          </button>
        </div>
      </div>
    </div>
  );
}
