import type {
  AdminPrescription,
  AdminPrescriptionList,
  Prescription,
  PrescriptionInput,
  PrescriptionStatus,
  StaffMedicine,
} from "../types";
import { apiFetch } from "./client";

/** The medicines a doctor can prescribe, with how many units the pharmacy has. */
export function fetchStaffMedicines(): Promise<StaffMedicine[]> {
  return apiFetch<StaffMedicine[]>("/api/staff/medicines");
}

function staffPath(visitId: string): string {
  return `/api/staff/appointments/${encodeURIComponent(visitId)}/prescription`;
}

/** A visit's prescription, for its doctor. */
export function fetchVisitPrescription(visitId: string): Promise<Prescription> {
  return apiFetch<Prescription>(staffPath(visitId));
}

/** Write a finished visit's prescription, or replace it until it is handed out. */
export function savePrescription(visitId: string, input: PrescriptionInput): Promise<Prescription> {
  return apiFetch<Prescription>(staffPath(visitId), {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

/** The prescription of one of the signed-in patient's visits. */
export function fetchMyPrescription(visitId: string): Promise<Prescription> {
  return apiFetch<Prescription>(`/api/visits/${encodeURIComponent(visitId)}/prescription`);
}

export function fetchAdminPrescriptions(
  status: PrescriptionStatus,
  search: string,
  limit: number,
  offset: number,
): Promise<AdminPrescriptionList> {
  const params = new URLSearchParams({ status, limit: String(limit), offset: String(offset) });
  const text = search.trim();
  if (text) params.set("q", text);
  return apiFetch<AdminPrescriptionList>(`/api/admin/prescriptions?${params.toString()}`);
}

export function fetchAdminPrescription(id: string): Promise<AdminPrescription> {
  return apiFetch<AdminPrescription>(`/api/admin/prescriptions/${encodeURIComponent(id)}`);
}

/** Hand the prescription out; a 409 names the medicines the pharmacy lacks. */
export function dispensePrescription(id: string): Promise<AdminPrescription> {
  return apiFetch<AdminPrescription>(
    `/api/admin/prescriptions/${encodeURIComponent(id)}/dispense`,
    { method: "POST" },
  );
}
