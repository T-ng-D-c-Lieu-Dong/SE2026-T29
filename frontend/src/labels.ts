import type { Gender, Role } from "./types";

export function doctorLabel(doctor: { title: string | null; full_name: string }): string {
  return doctor.title ? `${doctor.title} ${doctor.full_name}` : doctor.full_name;
}

/** Lower case without Vietnamese marks, so a search for "hoa" finds "Hoà" and "Hòa". */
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
