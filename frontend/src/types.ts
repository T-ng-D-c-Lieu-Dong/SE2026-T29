export type Role = "patient" | "receptionist" | "doctor" | "admin";
export type StaffRole = Exclude<Role, "patient">;
export type Gender = "male" | "female" | "other";
export type VisitStatus =
  "booked" | "checked_in" | "in_progress" | "completed" | "no_show" | "cancelled";
export type BookingSource = "online" | "walk_in";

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
  doctor: {
    id: string;
    full_name: string;
    specialty_name: string;
    title?: string | null;
    room?: string | null;
  } | null;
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
  /** The room's code, as patients see it. */
  room: string | null;
  room_id: string | null;
  slot_minutes: number;
  consultation_fee?: number;
  experience_years?: number | null;
  bio?: string | null;
  languages?: string | null;
  accepts_insurance?: boolean;
  avatar_url?: string | null;
  is_active: boolean;
  has_account: boolean;
  specialty: { id: string; name: string };
  working_hours: WorkingHoursBlock[];
}

export interface Slot {
  starts_at: string;
  ends_at?: string;
}

export interface AvailableDay {
  date: string;
  available_slots: number;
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
  consultation_fee?: number;
  patient_id?: string | null;
  patient_name?: string | null;
  patient_relationship?: FamilyRelationship | null;
  created_at: string;
  checked_in_at: string | null;
  started_at?: string | null;
  completed_at: string | null;
  queue_number?: number | null;
  queue_date?: string | null;
  booking_source?: BookingSource;
  cancelled_at: string | null;
  cancelled_by: "patient" | "clinic" | null;
  /** Why the clinic cancelled, when it said. */
  cancel_reason: string | null;
  /** The visit's prescription: waiting to be handed out, handed out, or none. */
  prescription_status: PrescriptionStatus | null;
  /** Until when the patient may still cancel; null once that is no longer possible. */
  cancellable_until: string | null;
  current_queue_number?: number | null;
  ahead_in_queue?: number | null;
  estimated_wait_minutes?: number | null;
  review_rating?: number | null;
}

export interface VisitList {
  items: Visit[];
  total: number;
  limit: number;
  offset: number;
}

export interface VisitUpdateInput {
  doctor_id?: string;
  starts_at?: string;
  reason?: string | null;
}

export interface ProfileUpdateInput {
  full_name?: string;
  phone?: string;
  date_of_birth?: string;
  gender?: Gender;
}

export interface ChangePasswordInput {
  current_password: string;
  new_password: string;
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
    id?: string | null;
    full_name: string;
    date_of_birth: string;
    gender: Gender;
    phone: string | null;
    allergies?: string | null;
    chronic_conditions?: string | null;
  } | null;
  checked_in_at: string | null;
  started_at?: string | null;
  completed_at: string | null;
  queue_number?: number | null;
  queue_date?: string | null;
  booking_source?: BookingSource;
  cancelled_at: string | null;
  cancelled_by: "patient" | "clinic" | null;
  cancel_reason: string | null;
  /** The visit's prescription: waiting to be handed out, handed out, or none. */
  prescription_status: PrescriptionStatus | null;
}

/** One page of the administration page's visits, and how many match in all. */
export interface AdminVisitList {
  items: StaffVisit[];
  total: number;
  limit: number;
  offset: number;
}

/** Filters for the administration page's visits; days are YYYY-MM-DD, both ends included. */
export interface AdminVisitQuery {
  dateFrom?: string;
  dateTo?: string;
  doctorId?: string;
  status?: VisitStatus;
  /** A patient's name or phone, or a booking code. */
  search?: string;
  limit: number;
  offset: number;
}

/** A doctor's time off; booked visits in it are cancelled for the clinic. */
export interface TimeOff {
  id: string;
  doctor_id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
}

export interface TimeOffCreated extends TimeOff {
  cancelled_visits: number;
}

export interface TimeOffInput {
  starts_at: string;
  ends_at: string;
  reason: string | null;
}

/** A patient on the administration page, with their account and visits. */
export interface AdminPatient {
  id: string;
  full_name: string;
  date_of_birth: string;
  gender: Gender;
  phone: string;
  email: string;
  /** False while the account is locked. */
  is_active: boolean;
  created_at: string;
  /** Visits with a doctor, booked or had, cancelled ones included. */
  visits: number;
  /** When the last visit the patient was seen at started. */
  last_visit_at: string | null;
}

export interface AdminPatientList {
  items: AdminPatient[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminPatientDetail extends AdminPatient {
  /** Newest first. */
  history: StaffVisit[];
}

/** A day from today on that has visits (cancelled ones aside), as YYYY-MM-DD in clinic time. */
export interface VisitDay {
  date: string;
  visits: number;
}

export interface StaffMember {
  id: string;
  email: string;
  full_name: string;
  role: StaffRole;
  is_active: boolean;
  doctor_id: string | null;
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
  holder_token?: string | null;
  patient_id?: string | null;
}

/** A new doctor and the account they sign in with; they get the clinic's default hours. */
export interface DoctorInput {
  specialty_id: string;
  full_name: string;
  title: string | null;
  /** One of the open rooms, or none yet. */
  room_id: string | null;
  slot_minutes: number;
  consultation_fee?: number;
  experience_years?: number | null;
  bio?: string | null;
  languages?: string | null;
  accepts_insurance?: boolean;
  account: { email: string; password: string };
}

/** Changes to a doctor; a field left out stays as it is. */
export interface DoctorUpdate {
  specialty_id?: string;
  full_name?: string;
  title?: string | null;
  /** Another open room, or null for none. */
  room_id?: string | null;
  slot_minutes?: number;
  consultation_fee?: number;
  experience_years?: number | null;
  bio?: string | null;
  languages?: string | null;
  accepts_insurance?: boolean;
}

/** A room in the clinic; a closed one takes no new doctors. */
export interface Room {
  id: string;
  code: string;
  name: string | null;
  floor: number | null;
  specialty: { id: string; name: string } | null;
  is_active: boolean;
  /** Doctors who see patients in it. */
  doctors: number;
}

export interface RoomInput {
  code: string;
  name: string | null;
  floor: number | null;
  specialty_id: string | null;
}

export type RoomUpdate = Partial<RoomInput> & { is_active?: boolean };

export interface DoctorCreated extends Doctor {
  account_email: string;
}

/** A doctor removed with their account: gone from every list. Their visits stay for the
 * patients' history, and the booked ones from now on were cancelled for the clinic. */
export interface DoctorRemoved {
  id: string;
  full_name: string;
  cancelled_visits: number;
}

/** A medicine the pharmacy keeps; its stock only moves by receiving, counting or dispensing. */
export interface Medicine {
  id: string;
  name: string;
  /** Such as "500 mg". */
  strength: string | null;
  /** What is counted: viên, chai, gói. */
  unit: string;
  /** For one unit, in đồng. */
  price: number;
  stock: number;
  low_stock_at: number;
  /** At or below its threshold, out of stock included. */
  is_low: boolean;
  /** False once the clinic stops keeping it. */
  is_active: boolean;
}

export interface MedicineInput {
  name: string;
  strength: string | null;
  unit: string;
  price: number;
  low_stock_at: number;
}

export type MedicineUpdate = Partial<MedicineInput> & { is_active?: boolean };

export type StockMovementKind = "import" | "dispense" | "adjust";

export interface StockMovement {
  id: string;
  medicine: { id: string; name: string; strength: string | null; unit: string };
  kind: StockMovementKind;
  /** Units in (positive) or out (negative). */
  quantity: number;
  stock_after: number;
  note: string | null;
  /** Who made it; null once that account is deleted. */
  actor_name: string | null;
  created_at: string;
}

export interface StockMovementList {
  items: StockMovement[];
  total: number;
}

export interface StockMovementQuery {
  medicineId: string;
  kind: StockMovementKind | "";
  limit: number;
  offset: number;
}

export type PrescriptionStatus = "pending" | "dispensed";

/** One medicine on a prescription, as it was when prescribed. */
export interface PrescriptionItem {
  medicine_id: string;
  name: string;
  strength: string | null;
  unit: string;
  unit_price: number;
  quantity: number;
  /** How to take it. */
  usage: string | null;
  days: number | null;
  amount: number;
}

export interface Prescription {
  id: string;
  visit_id: string;
  status: PrescriptionStatus;
  diagnosis: string;
  advice: string | null;
  doctor: VisitDoctor;
  items: PrescriptionItem[];
  /** What the medicines cost, in đồng. */
  total: number;
  created_at: string;
  updated_at: string;
  dispensed_at: string | null;
}

export interface PrescriptionVisit {
  id: string;
  booking_code: string | null;
  starts_at: string;
}

export interface AdminPrescriptionItem extends PrescriptionItem {
  /** Units the pharmacy has now. */
  in_stock: number;
}

export interface AdminPrescription extends Omit<Prescription, "items"> {
  items: AdminPrescriptionItem[];
  visit: PrescriptionVisit;
  patient_name: string;
}

export interface AdminPrescriptionSummary {
  id: string;
  status: PrescriptionStatus;
  visit: PrescriptionVisit;
  patient_name: string;
  doctor: VisitDoctor;
  /** How many medicines it has. */
  items: number;
  total: number;
  created_at: string;
  dispensed_at: string | null;
}

export interface AdminPrescriptionList {
  items: AdminPrescriptionSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface PrescriptionLineInput {
  medicine_id: string;
  quantity: number;
  usage: string | null;
  days: number | null;
}

export interface PrescriptionInput {
  diagnosis: string;
  advice: string | null;
  items: PrescriptionLineInput[];
}

/** A medicine a doctor can prescribe, with how many units the pharmacy has. */
export interface StaffMedicine {
  id: string;
  name: string;
  strength: string | null;
  unit: string;
  price: number;
  stock: number;
}

export interface Vitals {
  blood_pressure?: string | null;
  heart_rate?: number | null;
  temperature?: number | null;
  weight_kg?: number | null;
  height_cm?: number | null;
  spo2?: number | null;
}

export interface MedicalRecordInput {
  chief_complaint: string | null;
  vitals: Vitals | null;
  clinical_notes: string | null;
  diagnosis: string | null;
  treatment_plan: string | null;
  follow_up_date: string | null;
}

export interface MedicalRecord extends MedicalRecordInput {
  id: string;
  appointment_id: string;
  doctor_id: string;
  patient_id: string;
  created_at: string;
  updated_at: string;
}

export interface ClinicalProfileUpdate {
  allergies: string | null;
  chronic_conditions: string | null;
}

export interface ClinicalProfile extends ClinicalProfileUpdate {
  patient_id: string;
}

export interface DoctorPatient {
  id: string;
  full_name: string;
  date_of_birth: string;
  gender: Gender;
  allergies: string | null;
  chronic_conditions: string | null;
  visits_count: number;
  last_visit_at: string | null;
}

export interface DoctorPatientList {
  items: DoctorPatient[];
  total: number;
  limit: number;
  offset: number;
}

export interface PatientHistoryPrescription {
  id: string;
  status: PrescriptionStatus;
  diagnosis: string;
  advice: string | null;
  items: PrescriptionItem[];
}

export interface PatientHistoryVisit {
  appointment_id: string;
  booking_code: string | null;
  starts_at: string;
  doctor_name: string;
  specialty_name: string;
  reason: string | null;
  medical_record: MedicalRecord | null;
  prescription: PatientHistoryPrescription | null;
}

export interface PatientHistory {
  patient: DoctorPatient;
  visits: PatientHistoryVisit[];
}

export interface StaffPatientSearchResult {
  id: string;
  full_name: string;
  phone: string;
  date_of_birth: string;
  gender: Gender;
  has_account: boolean;
}

export interface WalkInNewPatient {
  full_name: string;
  phone: string;
  date_of_birth: string;
  gender: Gender;
}

export interface WalkInBookingInput {
  patient_id?: string;
  new_patient?: WalkInNewPatient;
  allow_duplicate_phone?: boolean;
  doctor_id: string;
  starts_at: string;
  reason: string | null;
  auto_check_in: boolean;
}

export type SlotState = "available" | "booked" | "held" | "time_off" | "past";

export interface SlotMapEntry {
  starts_at: string;
  ends_at: string;
  state: SlotState;
  held_by_me: boolean;
  hold_expires_at: string | null;
}

export interface SlotHold {
  id: string;
  doctor_id: string;
  starts_at: string;
  ends_at: string;
  expires_at: string;
}

export interface DoctorLiveStatus {
  doctor_id: string;
  full_name: string;
  title: string | null;
  specialty_id: string;
  specialty_name: string;
  room: string | null;
  slot_minutes: number;
  is_working_today: boolean;
  current_queue_number: number | null;
  waiting_count: number;
  estimated_wait_minutes: number;
  available_slots_today: number;
  total_slots_today: number;
}

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  visit_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationList {
  items: AppNotification[];
  unread_count: number;
}

export interface DoctorScheduleOverview {
  doctor: Doctor;
  time_off: TimeOff[];
}

export interface FollowUpInput {
  starts_at: string;
  reason: string | null;
}

export interface DoctorDailyStat {
  date: string;
  total: number;
  completed: number;
  no_show: number;
  cancelled: number;
}

export interface DoctorStats {
  days: number;
  total_visits: number;
  completed: number;
  no_show: number;
  cancelled: number;
  booked: number;
  checked_in: number;
  in_progress: number;
  completion_rate: number;
  no_show_rate: number;
  today_total: number;
  today_completed: number;
  today_waiting: number;
  daily: DoctorDailyStat[];
}

export interface StaffCreateInput {
  email: string;
  password: string;
  full_name: string;
  role: "receptionist" | "admin";
}

export interface DashboardLowStockMedicine {
  id: string;
  name: string;
  strength: string | null;
  unit: string;
  stock: number;
  low_stock_at: number;
}

export interface AdminDashboard {
  today_total: number;
  today_booked: number;
  today_checked_in: number;
  today_in_progress: number;
  today_completed: number;
  today_no_show: number;
  today_cancelled: number;
  last_30_days_total: number;
  last_30_days_completed: number;
  last_30_days_no_show: number;
  last_30_days_cancelled: number;
  pending_prescriptions_count: number;
  today_pharmacy_revenue: number;
  last_30_days_pharmacy_revenue: number;
  active_doctors_count: number;
  active_rooms_count: number;
  total_patients_count: number;
  low_stock_medicines: DashboardLowStockMedicine[];
  live_doctors: DoctorLiveStatus[];
}

export type FamilyRelationship = "parent" | "child" | "spouse" | "sibling" | "other";
export type WaitlistPeriod = "any" | "morning" | "afternoon";
export type WaitlistStatus = "active" | "notified" | "cancelled";
export type DirectorySort = "soonest" | "rating" | "fee_asc" | "fee_desc" | "experience";

export interface DoctorDirectoryItem extends Doctor {
  consultation_fee: number;
  accepts_insurance: boolean;
  avg_rating: number | null;
  review_count: number;
  top_tags: string[];
  next_available_slot: string | null;
  next_available_date: string | null;
  upcoming_slots: Slot[];
  available_slots_today: number;
}

export interface ReviewTagCount {
  tag: string;
  count: number;
}

export interface DoctorReview {
  id: string;
  appointment_id: string;
  doctor_id: string;
  reviewer_name: string;
  rating: number;
  tags: string[];
  comment: string | null;
  created_at: string;
}

export interface DoctorReviewSummary {
  avg_rating: number | null;
  review_count: number;
  rating_breakdown: Record<string, number>;
  tag_counts: ReviewTagCount[];
  items: DoctorReview[];
}

export interface DoctorDetail {
  doctor: DoctorDirectoryItem;
  reviews: DoctorReviewSummary;
}

export interface DoctorReviewInput {
  rating: number;
  tags: string[];
  comment: string | null;
}

export interface FamilyMember {
  id: string;
  full_name: string;
  date_of_birth: string;
  gender: Gender;
  phone: string;
  relationship: FamilyRelationship;
  allergies: string | null;
  chronic_conditions: string | null;
  created_at: string;
}

export interface FamilyMemberInput {
  full_name: string;
  date_of_birth: string;
  gender: Gender;
  phone: string;
  relationship: FamilyRelationship;
  allergies?: string | null;
  chronic_conditions?: string | null;
}

export type FamilyMemberUpdate = Partial<FamilyMemberInput>;

export interface PublicVisitLookupInput {
  booking_code: string;
  phone: string;
}

export interface PublicVisitLookup {
  booking_code: string;
  starts_at: string;
  ends_at: string | null;
  status: VisitStatus;
  doctor: VisitDoctor;
  consultation_fee: number;
  patient_name_masked: string;
  booking_source: BookingSource;
  queue_number: number | null;
  queue_date: string | null;
  current_queue_number: number | null;
  ahead_in_queue: number | null;
  estimated_wait_minutes: number | null;
}

export interface WaitlistEntry {
  id: string;
  doctor_id: string;
  doctor_name: string;
  doctor_title: string | null;
  specialty_name: string;
  desired_date: string;
  period: WaitlistPeriod;
  status: WaitlistStatus;
  created_at: string;
  notified_at: string | null;
}

export interface WaitlistCreateInput {
  doctor_id: string;
  desired_date: string;
  period: WaitlistPeriod;
}
