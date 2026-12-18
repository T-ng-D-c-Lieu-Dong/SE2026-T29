import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { advanceVisit, fetchStaffVisits } from "../../api/clinic";
import { describeError, type ErrorDescription } from "../../api/client";
import {
  fetchDoctorPatientHistory,
  fetchStaffMedicalRecord,
  saveMedicalRecord,
  updateClinicalProfile,
} from "../../api/medicalRecords";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PrescriptionDialog } from "../../components/PrescriptionDialog";
import { StatusBadge } from "../../components/StatusBadge";
import { goTo } from "../../hashRoute";
import { GENDER_LABELS } from "../../labels";
import { ageOn, formatDate, formatDateTime, todayInBookingZone } from "../../time";
import type { Account, MedicalRecord, StaffVisit, Vitals } from "../../types";
import { DoctorLayout } from "./DoctorLayout";

interface DoctorExamPageProps {
  account: Account;
  appointmentId: string;
}

export function DoctorExamPage({ account, appointmentId }: DoctorExamPageProps): ReactNode {
  const queryClient = useQueryClient();
  const [visitDate] = useState(() => todayInBookingZone());
  const visitsQuery = useQuery({
    queryKey: ["staff-visits", visitDate, ""],
    queryFn: () => fetchStaffVisits(visitDate),
  });
  const visit: StaffVisit | null =
    visitsQuery.data?.find((item) => item.id === appointmentId) ?? null;

  const recordQuery = useQuery({
    queryKey: ["staff-medical-record", appointmentId],
    queryFn: () => fetchStaffMedicalRecord(appointmentId),
  });

  const patientId = visit?.patient?.id ?? null;
  const historyQuery = useQuery({
    queryKey: ["doctor-patient-history", patientId],
    queryFn: () => fetchDoctorPatientHistory(patientId ?? ""),
    enabled: Boolean(patientId),
  });

  if (visitsQuery.isPending || recordQuery.isPending) {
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
        history={historyQuery.data ?? null}
        onChanged={() => {
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["staff-visits"] }),
            queryClient.invalidateQueries({
              queryKey: ["staff-medical-record", appointmentId],
            }),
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
  history: Awaited<ReturnType<typeof fetchDoctorPatientHistory>> | null;
  onChanged: () => void;
}

function ExamWorkspace({
  appointmentId,
  visit,
  initialRecord,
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
    chronicConditions.trim() ||
    history?.patient.chronic_conditions ||
    patient?.chronic_conditions;
  const pastVisits = (history?.visits ?? []).filter((item) => item.appointment_id !== appointmentId);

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
                <dt>Mã lịch</dt>
                <dd>
                  <code className="booking-code">{visit?.booking_code ?? "—"}</code>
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
            <ul className="history-list">
              {pastVisits.map((item) => (
                <li key={item.appointment_id} className="history-item">
                  <div className="history-item__head">
                    <strong>{formatDate(item.starts_at)}</strong>
                    <span>{item.specialty_name}</span>
                  </div>
                  {item.medical_record?.diagnosis ? (
                    <p className="history-item__diag">
                      Chẩn đoán: {item.medical_record.diagnosis}
                    </p>
                  ) : null}
                  {item.prescription ? (
                    <p className="cell-meta">
                      Đơn thuốc: {item.prescription.items.map((m) => m.name).join(", ") || "—"}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel" aria-label="Phiếu khám bệnh">
        <div className="panel__header panel__header--wrap">
          <div>
            <h2>Hồ sơ khám (EMR)</h2>
            <p className="panel__subtitle">Nhập sinh hiệu, ghi chú lâm sàng và chẩn đoán</p>
          </div>
          <div className="date-strip__nav">
            <button
              type="button"
              className="button button--ghost button--sm"
              onClick={() => {
                setShowRxDialog(true);
              }}
            >
              Kê / Sửa đơn thuốc
            </button>
            <a className="button button--ghost button--sm" href="#/kham-benh">
              Quay lại hàng đợi
            </a>
          </div>
        </div>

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
    </main>
  );
}
