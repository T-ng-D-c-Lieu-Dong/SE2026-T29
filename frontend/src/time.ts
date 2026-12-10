export const BOOKING_TIME_ZONE = "Asia/Ho_Chi_Minh";

const datePartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: BOOKING_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: BOOKING_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: BOOKING_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

// hourCycle h23 so midnight is 0, never 24.
const hourFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: BOOKING_TIME_ZONE,
  hour: "numeric",
  hourCycle: "h23",
});

function readPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((part) => part.type === type)?.value ?? "";
}

/** Calendar date (YYYY-MM-DD) of an instant in the booking timezone. */
export function dateInBookingZone(value: Date): string {
  const parts = datePartsFormatter.formatToParts(value);
  const year = readPart(parts, "year");
  const month = readPart(parts, "month");
  const day = readPart(parts, "day");
  if (!year || !month || !day) {
    throw new Error("Không thể xác định ngày theo múi giờ Asia/Ho_Chi_Minh");
  }
  return `${year}-${month}-${day}`;
}

/** Today's calendar date in the booking timezone, not the machine's timezone. */
export function todayInBookingZone(now: Date = new Date()): string {
  return dateInBookingZone(now);
}

/** "HH:mm" of an ISO timestamp in the booking timezone. */
export function formatTime(value: string | Date): string {
  return timeFormatter.format(new Date(value));
}

/** "DD/MM/YYYY" of an ISO timestamp in the booking timezone. */
export function formatDate(value: string | Date): string {
  return dateFormatter.format(new Date(value));
}

/** "DD/MM/YYYY HH:mm" of an ISO timestamp in the booking timezone. */
export function formatDateTime(value: string | Date): string {
  return `${formatDate(value)} ${formatTime(value)}`;
}

/** Hour of day (0–23) of an ISO timestamp in the booking timezone. */
export function hourInBookingZone(value: string | Date): number {
  const hour = readPart(hourFormatter.formatToParts(new Date(value)), "hour");
  if (!hour) {
    throw new Error("Không thể xác định giờ theo múi giờ Asia/Ho_Chi_Minh");
  }
  return Number(hour);
}

/** Adds whole days to a YYYY-MM-DD calendar date without timezone drift. */
export function addDays(date: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new Error(`Ngày không hợp lệ: ${date}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

/** Whole years between a YYYY-MM-DD birth date and today's date in the booking timezone. */
export function ageOn(dateOfBirth: string, today: string = todayInBookingZone()): number {
  const [birthYear, birthMonth, birthDay] = dateOfBirth.split("-").map(Number);
  const [year, month, day] = today.split("-").map(Number);
  const hadBirthday = month > birthMonth || (month === birthMonth && day >= birthDay);
  return year - birthYear - (hadBirthday ? 0 : 1);
}

/** A "YYYY-MM-DDTHH:mm" value of a datetime-local field, read as clinic time, in ISO 8601. */
export function clinicTimeToIso(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error(`Thời điểm không hợp lệ: ${value}`);
  }
  // Asia/Ho_Chi_Minh has no daylight saving time, so the offset is always +07:00.
  return `${value}:00+07:00`;
}
