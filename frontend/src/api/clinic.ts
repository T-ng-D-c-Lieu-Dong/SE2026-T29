import type {
  BookVisitInput,
  Doctor,
  DoctorCreated,
  DoctorInput,
  DoctorRemoved,
  DoctorUpdate,
  Slot,
  Specialty,
  StaffMember,
  StaffVisit,
  VersionInfo,
  Visit,
  VisitDay,
  VisitList,
} from "../types";
import { apiFetch } from "./client";

function post<T>(path: string, body?: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

// Catalog, open to everyone.

export function fetchSpecialties(): Promise<Specialty[]> {
  return apiFetch<Specialty[]>("/api/specialties");
}

/** Doctors who take bookings, of one specialty or of all. */
export function fetchDoctors(specialtyId?: string): Promise<Doctor[]> {
  const filter = specialtyId ? `?specialty_id=${encodeURIComponent(specialtyId)}` : "";
  return apiFetch<Doctor[]>(`/api/doctors${filter}`);
}

export function fetchDoctorSlots(doctorId: string, date: string): Promise<Slot[]> {
  return apiFetch<Slot[]>(
    `/api/doctors/${encodeURIComponent(doctorId)}/slots?date=${encodeURIComponent(date)}`,
  );
}

// A patient's own visits.

export function bookVisit(input: BookVisitInput): Promise<Visit> {
  return post<Visit>("/api/visits", input);
}

export function listVisits(limit: number, offset: number): Promise<VisitList> {
  return apiFetch<VisitList>(`/api/visits?limit=${limit}&offset=${offset}`);
}

export function cancelVisit(id: string): Promise<void> {
  return apiFetch<void>(`/api/visits/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// Reception and doctors.

export function fetchStaffVisits(date: string, doctorId?: string): Promise<StaffVisit[]> {
  const doctor = doctorId ? `&doctor_id=${encodeURIComponent(doctorId)}` : "";
  return apiFetch<StaffVisit[]>(
    `/api/staff/appointments?date=${encodeURIComponent(date)}${doctor}`,
  );
}

/** Days from today (clinic time) that have visits, with how many each has; a doctor gets
 * only their own. */
export function fetchVisitDays(doctorId?: string): Promise<VisitDay[]> {
  const doctor = doctorId ? `?doctor_id=${encodeURIComponent(doctorId)}` : "";
  return apiFetch<VisitDay[]>(`/api/staff/appointments/days${doctor}`);
}

export type VisitStep = "check-in" | "no-show" | "complete";

export function advanceVisit(id: string, step: VisitStep): Promise<StaffVisit> {
  return post<StaffVisit>(`/api/staff/appointments/${encodeURIComponent(id)}/${step}`);
}

// Administration.

/** Every specialty, hidden ones included. */
export function fetchAdminSpecialties(): Promise<Specialty[]> {
  return apiFetch<Specialty[]>("/api/admin/specialties");
}

export function fetchAllDoctors(): Promise<Doctor[]> {
  return apiFetch<Doctor[]>("/api/admin/doctors");
}

/** A doctor together with the account they sign in with to receive their visits. */
export function createDoctor(input: DoctorInput): Promise<DoctorCreated> {
  return post<DoctorCreated>("/api/admin/doctors", input);
}

export function updateDoctor(id: string, changes: DoctorUpdate): Promise<Doctor> {
  return apiFetch<Doctor>(`/api/admin/doctors/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

/** Remove a doctor and their account; see DoctorRemoved. */
export function removeDoctor(id: string): Promise<DoctorRemoved> {
  return apiFetch<DoctorRemoved>(`/api/admin/doctors/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/** Staff accounts; the admin page reads from it the email each doctor signs in with. */
export function fetchStaff(): Promise<StaffMember[]> {
  return apiFetch<StaffMember[]>("/api/admin/staff");
}

export function fetchVersion(): Promise<VersionInfo> {
  return apiFetch<VersionInfo>("/api/version");
}
