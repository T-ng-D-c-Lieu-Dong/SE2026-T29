import type {
  AdminDashboard,
  AdminPatient,
  AdminPatientDetail,
  AdminPatientList,
  AdminVisitList,
  AdminVisitQuery,
  AvailableDay,
  BookVisitInput,
  Doctor,
  DoctorCreated,
  DoctorInput,
  DoctorRemoved,
  DoctorUpdate,
  Room,
  RoomInput,
  RoomUpdate,
  Slot,
  Specialty,
  StaffCreateInput,
  StaffMember,
  StaffPatientSearchResult,
  StaffVisit,
  TimeOff,
  TimeOffCreated,
  TimeOffInput,
  VersionInfo,
  Visit,
  VisitDay,
  VisitList,
  VisitStatus,
  VisitUpdateInput,
  WalkInBookingInput,
  WorkingHoursBlock,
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

/** Doctors who take bookings, of one specialty or of all, optionally filtered by keyword. */
export function fetchDoctors(specialtyId?: string, q?: string): Promise<Doctor[]> {
  const params = new URLSearchParams();
  if (specialtyId) params.set("specialty_id", specialtyId);
  if (q && q.trim()) params.set("q", q.trim());
  const query = params.toString();
  return apiFetch<Doctor[]>(`/api/doctors${query ? `?${query}` : ""}`);
}

export function fetchDoctorSlots(doctorId: string, date: string): Promise<Slot[]> {
  return apiFetch<Slot[]>(
    `/api/doctors/${encodeURIComponent(doctorId)}/slots?date=${encodeURIComponent(date)}`,
  );
}

export function fetchDoctorAvailableDays(
  doctorId: string,
  from: string,
  to: string,
): Promise<AvailableDay[]> {
  const params = new URLSearchParams({ from, to });
  return apiFetch<AvailableDay[]>(
    `/api/doctors/${encodeURIComponent(doctorId)}/available-days?${params.toString()}`,
  );
}

// A patient's own visits.

export function bookVisit(input: BookVisitInput): Promise<Visit> {
  return post<Visit>("/api/visits", input);
}

export function listVisits(
  limit: number,
  offset: number,
  filters?: { status?: VisitStatus; upcoming?: boolean; q?: string },
): Promise<VisitList> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (filters?.status) params.set("status", filters.status);
  if (filters?.upcoming !== undefined) params.set("upcoming", String(filters.upcoming));
  if (filters?.q && filters.q.trim()) params.set("q", filters.q.trim());
  return apiFetch<VisitList>(`/api/visits?${params.toString()}`);
}

export function updateVisit(id: string, input: VisitUpdateInput): Promise<Visit> {
  return apiFetch<Visit>(`/api/visits/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function cancelVisit(id: string, reason?: string | null): Promise<void> {
  const query = reason && reason.trim() ? `?reason=${encodeURIComponent(reason.trim())}` : "";
  return apiFetch<void>(`/api/visits/${encodeURIComponent(id)}${query}`, { method: "DELETE" });
}

// Reception and doctors.

export function fetchStaffVisits(date: string, doctorId?: string): Promise<StaffVisit[]> {
  const doctor = doctorId ? `&doctor_id=${encodeURIComponent(doctorId)}` : "";
  return apiFetch<StaffVisit[]>(
    `/api/staff/appointments?date=${encodeURIComponent(date)}${doctor}`,
  );
}

export function fetchStaffVisit(id: string): Promise<StaffVisit> {
  return apiFetch<StaffVisit>(`/api/staff/appointments/${encodeURIComponent(id)}`);
}

/** Days from today (clinic time) that have visits, with how many each has; a doctor gets
 * only their own. */
export function fetchVisitDays(doctorId?: string): Promise<VisitDay[]> {
  const doctor = doctorId ? `?doctor_id=${encodeURIComponent(doctorId)}` : "";
  return apiFetch<VisitDay[]>(`/api/staff/appointments/days${doctor}`);
}

export type VisitStep = "check-in" | "start" | "no-show" | "complete";

export function advanceVisit(id: string, step: VisitStep): Promise<StaffVisit> {
  return post<StaffVisit>(`/api/staff/appointments/${encodeURIComponent(id)}/${step}`);
}

export function searchPatientsAtDesk(q: string): Promise<StaffPatientSearchResult[]> {
  return apiFetch<StaffPatientSearchResult[]>(
    `/api/staff/patients/search?q=${encodeURIComponent(q.trim())}`,
  );
}

export function bookWalkInVisit(input: WalkInBookingInput): Promise<StaffVisit> {
  return post<StaffVisit>("/api/staff/appointments/walk-in", input);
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

/** Every doctor's visits, filtered and a page at a time. */
export function fetchAdminVisits(query: AdminVisitQuery): Promise<AdminVisitList> {
  const params = new URLSearchParams({ limit: String(query.limit), offset: String(query.offset) });
  if (query.dateFrom) params.set("date_from", query.dateFrom);
  if (query.dateTo) params.set("date_to", query.dateTo);
  if (query.doctorId) params.set("doctor_id", query.doctorId);
  if (query.status) params.set("status", query.status);
  const search = query.search?.trim();
  if (search) params.set("q", search);
  return apiFetch<AdminVisitList>(`/api/admin/visits?${params.toString()}`);
}

/** Cancel a booked visit for the clinic; the patient sees the reason. */
export function cancelVisitForClinic(id: string, reason: string | null): Promise<StaffVisit> {
  return post<StaffVisit>(`/api/admin/visits/${encodeURIComponent(id)}/cancel`, { reason });
}

/** Replace a doctor's weekly hours. */
export function saveWorkingHours(doctorId: string, hours: WorkingHoursBlock[]): Promise<Doctor> {
  return apiFetch<Doctor>(`/api/admin/doctors/${encodeURIComponent(doctorId)}/working-hours`, {
    method: "PUT",
    body: JSON.stringify({ working_hours: hours }),
  });
}

/** A doctor's time off that has not ended yet. */
export function fetchTimeOff(doctorId: string): Promise<TimeOff[]> {
  return apiFetch<TimeOff[]>(`/api/admin/doctors/${encodeURIComponent(doctorId)}/time-off`);
}

export function addTimeOff(doctorId: string, input: TimeOffInput): Promise<TimeOffCreated> {
  return post<TimeOffCreated>(`/api/admin/doctors/${encodeURIComponent(doctorId)}/time-off`, input);
}

export function removeTimeOff(id: string): Promise<void> {
  return apiFetch<void>(`/api/admin/time-off/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Patients, newest account first; ``search`` matches the name, the phone or the email. */
export function fetchAdminPatients(
  search: string,
  limit: number,
  offset: number,
): Promise<AdminPatientList> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const text = search.trim();
  if (text) params.set("q", text);
  return apiFetch<AdminPatientList>(`/api/admin/patients?${params.toString()}`);
}

export function fetchAdminPatient(id: string): Promise<AdminPatientDetail> {
  return apiFetch<AdminPatientDetail>(`/api/admin/patients/${encodeURIComponent(id)}`);
}

/** Lock the account: the patient is signed out at once and cannot sign in. */
export function lockPatient(id: string): Promise<AdminPatient> {
  return post<AdminPatient>(`/api/admin/patients/${encodeURIComponent(id)}/lock`);
}

export function unlockPatient(id: string): Promise<AdminPatient> {
  return post<AdminPatient>(`/api/admin/patients/${encodeURIComponent(id)}/unlock`);
}

/** Every room, closed ones too, by floor and code. */
export function fetchRooms(): Promise<Room[]> {
  return apiFetch<Room[]>("/api/admin/rooms");
}

export function createRoom(input: RoomInput): Promise<Room> {
  return post<Room>("/api/admin/rooms", input);
}

/** Change a room, or close (is_active false) and reopen it. */
export function updateRoom(id: string, changes: RoomUpdate): Promise<Room> {
  return apiFetch<Room>(`/api/admin/rooms/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

/** Delete a room no doctor is in; one with doctors can only be closed. */
export function deleteRoom(id: string): Promise<void> {
  return apiFetch<void>(`/api/admin/rooms/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Staff accounts; the admin page reads from it the email each doctor signs in with. */
export function fetchStaff(): Promise<StaffMember[]> {
  return apiFetch<StaffMember[]>("/api/admin/staff");
}

export function createStaffAccount(input: StaffCreateInput): Promise<StaffMember> {
  return post<StaffMember>("/api/admin/staff", input);
}

export function setStaffActive(userId: string, isActive: boolean): Promise<StaffMember> {
  return apiFetch<StaffMember>(`/api/admin/staff/${encodeURIComponent(userId)}/active`, {
    method: "PATCH",
    body: JSON.stringify({ is_active: isActive }),
  });
}

export function fetchAdminDashboard(): Promise<AdminDashboard> {
  return apiFetch<AdminDashboard>("/api/admin/dashboard");
}

export function fetchVersion(): Promise<VersionInfo> {
  return apiFetch<VersionInfo>("/api/version");
}
