export type Role = "patient" | "receptionist" | "doctor" | "admin";
export type StaffRole = Exclude<Role, "patient">;
export type Gender = "male" | "female" | "other";
export type VisitStatus = "booked" | "checked_in" | "completed" | "no_show" | "cancelled";

export interface PatientProfile {
  id: string;
  full_name: string;
  date_of_birth: string;
  gender: Gender;
  phone: string;
}

export interface Account {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  patient: PatientProfile | null;
  doctor: { id: string; full_name: string; specialty_name: string } | null;
}

export interface Specialty {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
}

/** Weekly hours in clinic time; weekday 0 is Monday, end may be "24:00". */
export interface WorkingHoursBlock {
  weekday: number;
  start: string;
  end: string;
}

export interface Doctor {
  id: string;
  full_name: string;
  title: string | null;
  room: string | null;
  slot_minutes: number;
  is_active: boolean;
  has_account: boolean;
  specialty: { id: string; name: string };
  working_hours: WorkingHoursBlock[];
}

export interface Slot {
  starts_at: string;
  ends_at?: string;
}

export interface VisitDoctor {
  id: string;
  full_name: string;
  title: string | null;
  room: string | null;
  specialty_id: string;
  specialty_name: string;
}

export interface Visit {
  id: string;
  booking_code: string | null;
  starts_at: string;
  ends_at: string | null;
  status: VisitStatus;
  reason: string | null;
  doctor: VisitDoctor;
  created_at: string;
  checked_in_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_by: "patient" | "clinic" | null;
  /** Until when the patient may still cancel; null once that is no longer possible. */
  cancellable_until: string | null;
}

export interface VisitList {
  items: Visit[];
  total: number;
  limit: number;
  offset: number;
}

export interface StaffVisit {
  id: string;
  booking_code: string | null;
  starts_at: string;
  ends_at: string | null;
  status: VisitStatus;
  /** Only doctors get the reason. */
  reason: string | null;
  doctor: VisitDoctor;
  /** Doctors do not get the phone number. */
  patient: {
    full_name: string;
    date_of_birth: string;
    gender: Gender;
    phone: string | null;
  } | null;
  checked_in_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_by: "patient" | "clinic" | null;
}

export interface StaffMember {
  id: string;
  email: string;
  full_name: string;
  role: StaffRole;
  is_active: boolean;
  doctor_id: string | null;
}

export interface TimeOffCreated {
  id: string;
  doctor_id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
  cancelled_visits: number;
}

export interface VersionInfo {
  release: string;
  commit_sha: string;
  environment?: string;
  fault_active?: boolean;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput extends LoginInput {
  full_name: string;
  phone: string;
  date_of_birth: string;
  gender: Gender;
}

export interface BookVisitInput {
  doctor_id: string;
  starts_at: string;
  reason: string | null;
}

/** Roles an administrator gives on their own; a doctor's account comes with the doctor. */
export type NewStaffRole = Exclude<StaffRole, "doctor">;

export interface StaffInput {
  email: string;
  password: string;
  full_name: string;
  role: NewStaffRole;
}

export interface SpecialtyInput {
  code: string;
  name: string;
  description: string | null;
}

/** A new doctor and the account they sign in with; they get the clinic's default hours. */
export interface DoctorInput {
  specialty_id: string;
  full_name: string;
  title: string | null;
  room: string | null;
  slot_minutes: number;
  account: { email: string; password: string };
}

export interface DoctorCreated extends Doctor {
  account_email: string;
}

export interface TimeOffInput {
  starts_at: string;
  ends_at: string;
  reason: string | null;
}
