import type {
  AppNotification,
  DoctorLiveStatus,
  NotificationList,
  SlotHold,
  SlotMapEntry,
} from "../types";
import { apiFetch } from "./client";

const HOLDER_KEY = "clinic.booking.holder_token";

export function getBookingHolderToken(): string {
  try {
    const existing = sessionStorage.getItem(HOLDER_KEY);
    if (existing && existing.length >= 8) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `hold-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(HOLDER_KEY, generated);
    return generated;
  } catch {
    return `hold-${Date.now()}-fallback`;
  }
}

export function fetchClinicLiveStatus(): Promise<DoctorLiveStatus[]> {
  return apiFetch<DoctorLiveStatus[]>("/api/clinic/live-status");
}

export function fetchDoctorSlotMap(
  doctorId: string,
  date: string,
  holderToken?: string,
): Promise<SlotMapEntry[]> {
  const params = new URLSearchParams({ date });
  if (holderToken) params.set("holder_token", holderToken);
  return apiFetch<SlotMapEntry[]>(
    `/api/doctors/${encodeURIComponent(doctorId)}/slot-map?${params.toString()}`,
  );
}

export function createSlotHold(
  doctorId: string,
  startsAt: string,
  holderToken: string,
): Promise<SlotHold> {
  return apiFetch<SlotHold>(`/api/doctors/${encodeURIComponent(doctorId)}/slot-holds`, {
    method: "POST",
    body: JSON.stringify({ starts_at: startsAt, holder_token: holderToken }),
  });
}

export function releaseSlotHold(holdId: string, holderToken?: string): Promise<void> {
  const qs = holderToken ? `?holder_token=${encodeURIComponent(holderToken)}` : "";
  return apiFetch<void>(`/api/slot-holds/${encodeURIComponent(holdId)}${qs}`, {
    method: "DELETE",
  });
}

export function fetchNotifications(limit = 20): Promise<NotificationList> {
  return apiFetch<NotificationList>(`/api/notifications?limit=${limit}`);
}

export function markNotificationRead(id: string): Promise<AppNotification> {
  return apiFetch<AppNotification>(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: "PATCH",
  });
}

export function markAllNotificationsRead(): Promise<void> {
  return apiFetch<void>("/api/notifications/read-all", { method: "POST" });
}
