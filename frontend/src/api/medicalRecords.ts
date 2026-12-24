import type {
  ClinicalProfile,
  ClinicalProfileUpdate,
  DoctorPatientList,
  MedicalRecord,
  MedicalRecordInput,
  PatientHistory,
} from "../types";
import { ApiError, apiFetch } from "./client";

export async function fetchStaffMedicalRecord(
  appointmentId: string,
): Promise<MedicalRecord | null> {
  try {
    return await apiFetch<MedicalRecord>(
      `/api/staff/appointments/${encodeURIComponent(appointmentId)}/medical-record`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export function saveMedicalRecord(
  appointmentId: string,
  input: MedicalRecordInput,
): Promise<MedicalRecord> {
  return apiFetch<MedicalRecord>(
    `/api/staff/appointments/${encodeURIComponent(appointmentId)}/medical-record`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
}

export function updateClinicalProfile(
  patientId: string,
  input: ClinicalProfileUpdate,
): Promise<ClinicalProfile> {
  return apiFetch<ClinicalProfile>(
    `/api/staff/patients/${encodeURIComponent(patientId)}/clinical-profile`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export function fetchDoctorPatients(
  q: string,
  limit: number,
  offset: number,
): Promise<DoctorPatientList> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (q.trim()) params.set("q", q.trim());
  return apiFetch<DoctorPatientList>(`/api/doctor/patients?${params.toString()}`);
}

export function fetchDoctorPatientHistory(patientId: string): Promise<PatientHistory> {
  return apiFetch<PatientHistory>(
    `/api/doctor/patients/${encodeURIComponent(patientId)}/history`,
  );
}

export async function fetchMyMedicalRecord(visitId: string): Promise<MedicalRecord | null> {
  try {
    return await apiFetch<MedicalRecord>(
      `/api/visits/${encodeURIComponent(visitId)}/medical-record`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}
