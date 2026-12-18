import { doctorLabel } from "./labels";
import type { Visit } from "./types";

function toIcsTimestamp(iso: string): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

export function downloadVisitIcs(visit: Visit): void {
  const start = toIcsTimestamp(visit.starts_at);
  const end = visit.ends_at
    ? toIcsTimestamp(visit.ends_at)
    : toIcsTimestamp(new Date(new Date(visit.starts_at).getTime() + 30 * 60000).toISOString());
  const summary = `Khám ${visit.doctor.specialty_name} - ${doctorLabel(visit.doctor)}`;
  const location = visit.doctor.room ? `Phòng ${visit.doctor.room}` : "Phòng khám";
  const description = [
    visit.booking_code ? `Mã lịch: ${visit.booking_code}` : null,
    visit.reason ? `Lý do: ${visit.reason}` : null,
  ]
    .filter(Boolean)
    .join("\\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Clinic Booking//VI",
    "BEGIN:VEVENT",
    `UID:${visit.id}@clinic-booking`,
    `DTSTAMP:${toIcsTimestamp(new Date().toISOString())}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${summary}`,
    `LOCATION:${location}`,
    description ? `DESCRIPTION:${description}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");

  const blob = new Blob([lines], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `lich-kham-${visit.booking_code ?? visit.id}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
