import type { Account, Doctor, Prescription, StaffVisit, Visit } from "../types";

export const patientAccount: Account = {
  id: "u-patient",
  email: "lan@example.test",
  full_name: "Trần Thị Lan",
  role: "patient",
  patient: {
    id: "p-1",
    full_name: "Trần Thị Lan",
    date_of_birth: "1990-05-17",
    gender: "female",
    phone: "0912345678",
  },
  doctor: null,
};

export const receptionAccount: Account = {
  id: "u-reception",
  email: "mai@example.test",
  full_name: "Lễ tân Mai",
  role: "receptionist",
  patient: null,
  doctor: null,
};

export const doctorAccount: Account = {
  id: "u-doctor",
  email: "an@example.test",
  full_name: "Nguyễn Văn An",
  role: "doctor",
  patient: null,
  doctor: { id: "d-1", full_name: "Nguyễn Văn An", specialty_name: "Tim mạch" },
};

export const cardiologist: Doctor = {
  id: "d-1",
  full_name: "Nguyễn Văn An",
  title: "ThS.BS",
  room: "P.201",
  room_id: "r-1",
  slot_minutes: 20,
  is_active: true,
  has_account: true,
  specialty: { id: "s-1", name: "Tim mạch" },
  working_hours: [{ weekday: 0, start: "07:30", end: "11:30" }],
};

export const SLOT = "2026-12-14T09:20:00+07:00";

export const bookedVisit: Visit = {
  id: "v-1",
  booking_code: "K7Q2M9XA",
  starts_at: SLOT,
  ends_at: "2026-12-14T09:40:00+07:00",
  status: "booked",
  reason: "Đau ngực",
  doctor: {
    id: "d-1",
    full_name: "Nguyễn Văn An",
    title: "ThS.BS",
    room: "P.201",
    specialty_id: "s-1",
    specialty_name: "Tim mạch",
  },
  created_at: "2026-12-10T03:00:00+00:00",
  checked_in_at: null,
  completed_at: null,
  cancelled_at: null,
  cancelled_by: null,
  cancel_reason: null,
  prescription_status: null,
  cancellable_until: "2026-12-14T07:20:00+07:00",
};

export function staffVisit(overrides: Partial<StaffVisit> = {}): StaffVisit {
  return {
    id: "v-1",
    booking_code: "K7Q2M9XA",
    starts_at: SLOT,
    ends_at: "2026-12-14T09:40:00+07:00",
    status: "booked",
    reason: null,
    doctor: bookedVisit.doctor,
    patient: {
      full_name: "Trần Thị Lan",
      date_of_birth: "1990-05-17",
      gender: "female",
      phone: "0912345678",
    },
    checked_in_at: null,
    completed_at: null,
    cancelled_at: null,
    cancelled_by: null,
    cancel_reason: null,
    prescription_status: null,
    ...overrides,
  };
}

export function prescription(overrides: Partial<Prescription> = {}): Prescription {
  return {
    id: "p-1",
    visit_id: "v-1",
    status: "pending",
    diagnosis: "Viêm họng cấp",
    advice: "Tái khám sau 5 ngày",
    doctor: bookedVisit.doctor,
    items: [
      {
        medicine_id: "m-1",
        name: "Paracetamol",
        strength: "500 mg",
        unit: "viên",
        unit_price: 1500,
        quantity: 10,
        usage: "Uống 1 viên sau ăn",
        days: 5,
        amount: 15000,
      },
    ],
    total: 15000,
    created_at: "2026-12-14T02:40:00+00:00",
    updated_at: "2026-12-14T02:40:00+00:00",
    dispensed_at: null,
    ...overrides,
  };
}
