import type {
  DirectorySort,
  DoctorDetail,
  DoctorDirectoryItem,
  DoctorReview,
  DoctorReviewInput,
  FamilyMember,
  FamilyMemberInput,
  FamilyMemberUpdate,
  PublicVisitLookup,
  PublicVisitLookupInput,
  WaitlistCreateInput,
  WaitlistEntry,
} from "../types";
import { apiFetch } from "./client";

export interface DoctorDirectoryParams {
  specialtyId?: string;
  q?: string;
  acceptsInsurance?: boolean;
  availableToday?: boolean;
  sort?: DirectorySort;
  date?: string;
}

export function fetchDoctorDirectory(
  params: DoctorDirectoryParams = {},
): Promise<DoctorDirectoryItem[]> {
  const qs = new URLSearchParams();
  if (params.specialtyId) qs.set("specialty_id", params.specialtyId);
  if (params.q && params.q.trim()) qs.set("q", params.q.trim());
  if (params.acceptsInsurance !== undefined) {
    qs.set("accepts_insurance", String(params.acceptsInsurance));
  }
  if (params.availableToday) qs.set("available_today", "true");
  if (params.sort) qs.set("sort", params.sort);
  if (params.date) qs.set("date", params.date);
  const query = qs.toString();
  return apiFetch<DoctorDirectoryItem[]>(`/api/doctors/directory${query ? `?${query}` : ""}`);
}

export function fetchDoctorDetail(doctorId: string, date?: string): Promise<DoctorDetail> {
  const qs = date ? `?date=${encodeURIComponent(date)}` : "";
  return apiFetch<DoctorDetail>(`/api/doctors/${encodeURIComponent(doctorId)}/detail${qs}`);
}

export function createVisitReview(
  visitId: string,
  input: DoctorReviewInput,
): Promise<DoctorReview> {
  return apiFetch<DoctorReview>(`/api/visits/${encodeURIComponent(visitId)}/review`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchFamilyMembers(): Promise<FamilyMember[]> {
  return apiFetch<FamilyMember[]>("/api/family-members");
}

export function createFamilyMember(input: FamilyMemberInput): Promise<FamilyMember> {
  return apiFetch<FamilyMember>("/api/family-members", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateFamilyMember(id: string, input: FamilyMemberUpdate): Promise<FamilyMember> {
  return apiFetch<FamilyMember>(`/api/family-members/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteFamilyMember(id: string): Promise<void> {
  return apiFetch<void>(`/api/family-members/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function lookupPublicVisit(input: PublicVisitLookupInput): Promise<PublicVisitLookup> {
  return apiFetch<PublicVisitLookup>("/api/public/visits/lookup", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchWaitlist(): Promise<WaitlistEntry[]> {
  return apiFetch<WaitlistEntry[]>("/api/waitlist");
}

export function joinWaitlist(input: WaitlistCreateInput): Promise<WaitlistEntry> {
  return apiFetch<WaitlistEntry>("/api/waitlist", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function cancelWaitlist(id: string): Promise<void> {
  return apiFetch<void>(`/api/waitlist/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
