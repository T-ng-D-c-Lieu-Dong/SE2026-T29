/** A slot a visitor chose before signing in: kept in this tab while they sign in or sign up, so
 * the booking page opens on it again afterwards. Nothing is reserved on the server meanwhile. */
export interface BookingHold {
  doctorId: string;
  startsAt: string;
  /** The day of the slot in the clinic's calendar, YYYY-MM-DD. */
  date: string;
  reason: string;
  /** The booking page's hash, with its specialty filter: where signing in leads back to. */
  returnHash: string;
}

const KEY = "booking-hold";

export function saveHold(hold: BookingHold): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(hold));
  } catch {
    // Storage off or full: the visitor chooses the slot again after signing in.
  }
}

export function readHold(): BookingHold | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (raw === null) {
      return null;
    }
    const value = JSON.parse(raw) as Partial<BookingHold>;
    const fields = [value.doctorId, value.startsAt, value.date, value.reason, value.returnHash];
    return fields.every((field) => typeof field === "string") ? (value as BookingHold) : null;
  } catch {
    return null;
  }
}

export function clearHold(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to clear.
  }
}
