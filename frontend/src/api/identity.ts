/**
 * Per-browser caller identity for the booking API (ADR-002).
 *
 * The API scopes appointments to the `X-User-Id` header. With no accounts, the browser keeps a
 * random identifier in localStorage and sends it, so each browser sees only its own bookings.
 * It identifies a browser, not a person: clearing site data loses access to earlier bookings,
 * and anyone who obtains the value can act as that browser.
 */

export const USER_ID_HEADER = "X-User-Id";
export const USER_ID_STORAGE_KEY = "booking.userId";

// Only ids this module creates are reused, so a tampered value never reaches the API as an
// identity it would reject (reserved names, over 100 characters).
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let pageUserId: string | undefined;

function newUserId(): string {
  // randomUUID exists only in secure contexts; the demo host is served over plain HTTP.
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
}

export function browserUserId(): string {
  try {
    const stored = window.localStorage.getItem(USER_ID_STORAGE_KEY);
    if (stored !== null && UUID_V4.test(stored)) {
      return stored;
    }
    const created = newUserId();
    window.localStorage.setItem(USER_ID_STORAGE_KEY, created);
    return created;
  } catch {
    // Storage is blocked (private mode, site data disabled): keep one id for this page load.
    pageUserId ??= newUserId();
    return pageUserId;
  }
}
