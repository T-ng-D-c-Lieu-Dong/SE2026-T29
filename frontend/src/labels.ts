import { addDays, weekdayOf } from "./time";
import type { Gender, PrescriptionStatus, Role } from "./types";

export function doctorLabel(doctor: { title: string | null; full_name: string }): string {
  return doctor.title ? `${doctor.title} ${doctor.full_name}` : doctor.full_name;
}

/** Lower case without Vietnamese marks, so a search for "hoa" finds "Hoà" and "Hòa". */
/** A room as a choice: its code, then its name and floor when it has them. */
export function roomLabel(room: {
  code: string;
  name: string | null;
  floor: number | null;
}): string {
  return [room.code, room.name, room.floor === null ? null : `Tầng ${room.floor}`]
    .filter(Boolean)
    .join(" · ");
}

/** A medicine by its name and strength: "Paracetamol 500 mg". */
export function medicineLabel(medicine: { name: string; strength: string | null }): string {
  return medicine.strength ? `${medicine.name} ${medicine.strength}` : medicine.name;
}

const MONEY = new Intl.NumberFormat("vi-VN");

/** An amount in đồng: "1.500 đ". */
export function formatMoney(amount: number): string {
  return `${MONEY.format(amount)} đ`;
}

export function searchKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

export const GENDER_LABELS: Record<Gender, string> = {
  female: "Nữ",
  male: "Nam",
  other: "Khác",
};

export const WEEKDAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

export const ROLE_LABELS: Record<Role, string> = {
  patient: "Bệnh nhân",
  receptionist: "Lễ tân",
  doctor: "Bác sĩ",
  admin: "Quản trị",
};

export const PRESCRIPTION_STATUS_LABELS: Record<PrescriptionStatus, string> = {
  pending: "Chờ phát thuốc",
  dispensed: "Đã phát thuốc",
};

/** "Hôm nay", "Ngày mai", or the weekday and date, with the year only when it is not this one. */
export function dayLabel(date: string, today: string): string {
  if (date === today) {
    return "Hôm nay";
  }
  if (date === addDays(today, 1)) {
    return "Ngày mai";
  }
  const [year, month, day] = date.split("-");
  const sameYear = year === today.slice(0, 4);
  return `${WEEKDAY_LABELS[weekdayOf(date)]} ${day}/${month}${sameYear ? "" : `/${year}`}`;
}
