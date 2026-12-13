import type { Gender, Role } from "./types";

export function doctorLabel(doctor: { title: string | null; full_name: string }): string {
  return doctor.title ? `${doctor.title} ${doctor.full_name}` : doctor.full_name;
}

/** A specialty code from its name: no accents, lower case, words joined by "-" (at most 40). */
export function specialtyCode(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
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
