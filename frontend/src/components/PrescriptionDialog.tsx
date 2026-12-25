import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { describeError } from "../api/client";
import {
  fetchStaffMedicines,
  fetchVisitPrescription,
  savePrescription,
} from "../api/prescriptions";
import { medicineLabel } from "../labels";
import type { Prescription, PrescriptionInput, StaffMedicine, StaffVisit } from "../types";
import { ErrorBanner } from "./Banners";
import { FormDialog } from "./FormDialog";
import { PrescriptionView } from "./PrescriptionView";
import { ViewDialog } from "./ViewDialog";

/** The doctor's prescription for a finished visit: written here, changed until the pharmacy
 * hands it out, then only read. */
export function PrescriptionDialog({
  visit,
  defaultDiagnosis,
  defaultAdvice,
  onSaved,
  onClose,
}: {
  visit: StaffVisit;
  defaultDiagnosis?: string;
  defaultAdvice?: string;
  onSaved: (prescription: Prescription) => void;
  onClose: () => void;
}): ReactNode {
  const patientName = visit.patient?.full_name ?? "bệnh nhân";
  const dispensed = visit.prescription_status === "dispensed";
  const existingQuery = useQuery({
    queryKey: ["visit-prescription", visit.id],
    queryFn: () => fetchVisitPrescription(visit.id),
    enabled: visit.prescription_status !== null,
  });
  const medicinesQuery = useQuery({
    queryKey: ["staff-medicines"],
    queryFn: fetchStaffMedicines,
    enabled: !dispensed,
  });
  const failure = existingQuery.error ?? medicinesQuery.error;

  if (failure) {
    return (
      <ViewDialog title={`Đơn thuốc của ${patientName}`} onClose={onClose}>
        <ErrorBanner {...describeError(failure)} />
      </ViewDialog>
    );
  }
  const existing = existingQuery.data;
  if (dispensed) {
    return (
      <ViewDialog title={`Đơn thuốc của ${patientName}`} onClose={onClose} wide>
        {existing ? (
          <PrescriptionView prescription={existing} />
        ) : (
          <p className="loading" role="status">
            Đang tải đơn thuốc…
          </p>
        )}
      </ViewDialog>
    );
  }
  if ((visit.prescription_status !== null && !existing) || !medicinesQuery.data) {
    return (
      <ViewDialog title={`Đơn thuốc của ${patientName}`} onClose={onClose}>
        <p className="loading" role="status">
          Đang tải danh mục thuốc…
        </p>
      </ViewDialog>
    );
  }
  return (
    <PrescriptionForm
      visit={visit}
      patientName={patientName}
      initial={existing ?? null}
      defaultDiagnosis={defaultDiagnosis}
      defaultAdvice={defaultAdvice}
      medicines={medicinesQuery.data}
      onSaved={onSaved}
      onClose={onClose}
    />
  );
}

interface Line {
  key: number;
  medicineId: string;
  quantity: string;
  days: string;
  usage: string;
}

let nextKey = 0;

function emptyLine(): Line {
  nextKey += 1;
  return { key: nextKey, medicineId: "", quantity: "", days: "", usage: "" };
}

function linesOf(prescription: Prescription | null): Line[] {
  if (!prescription) {
    return [emptyLine()];
  }
  return prescription.items.map((item) => {
    nextKey += 1;
    return {
      key: nextKey,
      medicineId: item.medicine_id,
      quantity: String(item.quantity),
      days: item.days === null ? "" : String(item.days),
      usage: item.usage ?? "",
    };
  });
}

interface Choice {
  id: string;
  label: string;
}

/** The medicines a line can take: those the clinic keeps, with their stock, and any already on
 * the prescription that the clinic has since stopped keeping. */
function choicesOf(medicines: StaffMedicine[], initial: Prescription | null): Choice[] {
  const choices: Choice[] = medicines.map((medicine) => ({
    id: medicine.id,
    label: `${medicineLabel(medicine)} · còn ${medicine.stock} ${medicine.unit}`,
  }));
  for (const item of initial?.items ?? []) {
    if (!medicines.some((medicine) => medicine.id === item.medicine_id)) {
      choices.push({ id: item.medicine_id, label: `${medicineLabel(item)} (đã ngừng dùng)` });
    }
  }
  return choices;
}

function PrescriptionForm({
  visit,
  patientName,
  initial,
  defaultDiagnosis,
  defaultAdvice,
  medicines,
  onSaved,
  onClose,
}: {
  visit: StaffVisit;
  patientName: string;
  initial: Prescription | null;
  defaultDiagnosis?: string;
  defaultAdvice?: string;
  medicines: StaffMedicine[];
  onSaved: (prescription: Prescription) => void;
  onClose: () => void;
}): ReactNode {
  const [diagnosis, setDiagnosis] = useState(initial?.diagnosis ?? defaultDiagnosis ?? "");
  const [advice, setAdvice] = useState(initial?.advice ?? defaultAdvice ?? "");
  const [lines, setLines] = useState<Line[]>(() => linesOf(initial));
  const choices = choicesOf(medicines, initial);
  const mutation = useMutation({
    mutationFn: (input: PrescriptionInput) => savePrescription(visit.id, input),
    onSuccess: onSaved,
  });

  function change(key: number, fields: Partial<Line>): void {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...fields } : line)),
    );
  }

  return (
    <FormDialog
      open
      wide
      title={initial ? `Sửa đơn thuốc của ${patientName}` : `Kê đơn cho ${patientName}`}
      submitLabel="Lưu đơn thuốc"
      pendingLabel="Đang lưu…"
      isPending={mutation.isPending}
      error={mutation.error ? describeError(mutation.error) : null}
      onCancel={onClose}
      onSubmit={() => {
        mutation.mutate({
          diagnosis: diagnosis.trim(),
          advice: advice.trim() || null,
          items: lines.map((line) => ({
            medicine_id: line.medicineId,
            quantity: Number(line.quantity),
            usage: line.usage.trim() || null,
            days: line.days === "" ? null : Number(line.days),
          })),
        });
      }}
    >
      <label className="field">
        <span>Chẩn đoán</span>
        <input
          required
          maxLength={500}
          value={diagnosis}
          onChange={(event) => {
            setDiagnosis(event.target.value);
          }}
        />
      </label>

      <div className="prescription-lines">
        {lines.map((line, index) => {
          const taken = new Set(
            lines.filter((other) => other.key !== line.key).map((other) => other.medicineId),
          );
          return (
            <fieldset key={line.key} className="prescription-line">
              <legend>Thuốc {index + 1}</legend>
              <label className="field">
                <span>Tên thuốc</span>
                <select
                  required
                  value={line.medicineId}
                  onChange={(event) => {
                    change(line.key, { medicineId: event.target.value });
                  }}
                >
                  <option value="">— Chọn thuốc —</option>
                  {choices.map((choice) => (
                    <option key={choice.id} value={choice.id} disabled={taken.has(choice.id)}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Số lượng</span>
                <input
                  type="number"
                  required
                  min={1}
                  max={10_000}
                  value={line.quantity}
                  onChange={(event) => {
                    change(line.key, { quantity: event.target.value });
                  }}
                />
              </label>
              <label className="field">
                <span>Số ngày</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={line.days}
                  onChange={(event) => {
                    change(line.key, { days: event.target.value });
                  }}
                />
              </label>
              <label className="field prescription-line__usage">
                <span>Cách dùng</span>
                <input
                  maxLength={200}
                  placeholder="Uống 1 viên sau ăn, ngày 2 lần"
                  value={line.usage}
                  onChange={(event) => {
                    change(line.key, { usage: event.target.value });
                  }}
                />
              </label>
              <button
                type="button"
                className="button button--sm button--danger-ghost prescription-line__remove"
                disabled={lines.length === 1}
                aria-label={`Bỏ thuốc ${index + 1}`}
                onClick={() => {
                  setLines((current) => current.filter((other) => other.key !== line.key));
                }}
              >
                Bỏ
              </button>
            </fieldset>
          );
        })}
      </div>
      <button
        type="button"
        className="button button--ghost"
        disabled={lines.length >= 30}
        onClick={() => {
          setLines((current) => [...current, emptyLine()]);
        }}
      >
        Thêm thuốc
      </button>

      <label className="field">
        <span>Lời dặn (không bắt buộc)</span>
        <textarea
          rows={2}
          maxLength={1000}
          placeholder="Tái khám sau 5 ngày, uống nhiều nước"
          value={advice}
          onChange={(event) => {
            setAdvice(event.target.value);
          }}
        />
      </label>
    </FormDialog>
  );
}
