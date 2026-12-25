import type {
  DoctorScheduleOverview,
  DoctorStats,
  FollowUpInput,
  StaffVisit,
  TimeOffCreated,
  TimeOffInput,
} from "../types";
import { apiFetch } from "./client";

export function fetchDoctorSchedule(): Promise<DoctorScheduleOverview> {
  return apiFetch<DoctorScheduleOverview>("/api/doctor/schedule");
}

export function createDoctorTimeOff(input: TimeOffInput): Promise<TimeOffCreated> {
  return apiFetch<TimeOffCreated>("/api/doctor/time-off", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteDoctorTimeOff(id: string): Promise<void> {
  return apiFetch<void>(`/api/doctor/time-off/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function bookDoctorFollowUp(
  appointmentId: string,
  input: FollowUpInput,
): Promise<StaffVisit> {
  return apiFetch<StaffVisit>(
    `/api/doctor/appointments/${encodeURIComponent(appointmentId)}/follow-up`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function fetchDoctorStats(days = 30): Promise<DoctorStats> {
  return apiFetch<DoctorStats>(`/api/doctor/stats?days=${days}`);
}
