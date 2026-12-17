import { hashParts } from "../../hashRoute";
import type { Account } from "../../types";

/** The pages of the public site and of a signed-in patient. */
export type SitePage = "home" | "booking" | "visits" | "profile" | "sign-in";

/** Each page's part of the URL after `#/`; the home page has none. */
const PAGE_HASHES: Record<SitePage, string> = {
  home: "",
  booking: "dat-lich",
  visits: "lich-cua-toi",
  profile: "ho-so",
  "sign-in": "dang-nhap",
};

/** Pages only a signed-in patient sees; a visitor who opens one is asked to sign in first. */
export const PATIENT_PAGES: readonly SitePage[] = ["visits", "profile"];

export function siteHref(page: SitePage): string {
  return `#/${PAGE_HASHES[page]}`;
}

/** The booking page, showing one specialty (`#/dat-lich/<id>`) or all of them. */
export function bookingHref(specialtyId?: string): string {
  const base = siteHref("booking");
  return specialtyId ? `${base}/${encodeURIComponent(specialtyId)}` : base;
}

/** The specialty the booking page's hash shows; empty for all of them. */
export function bookingSpecialty(hash: string): string {
  const [, specialtyId = ""] = hashParts(hash);
  return specialtyId;
}

/** The page a URL hash names; the home page for any hash that names none. */
export function sitePageFromHash(hash: string): SitePage {
  const [id = ""] = hashParts(hash);
  const entry = Object.entries(PAGE_HASHES).find(([, value]) => value === id);
  return entry ? (entry[0] as SitePage) : "home";
}

/** Where to go once signed in on a page: a patient goes back to the slot they chose before
 * signing in, or stays on the patient page they were sent to sign in from, or else goes to their
 * visits; staff go to their own page, which has no hash. */
export function hashAfterSignIn(
  account: Account,
  page: SitePage,
  heldHash: string | null = null,
): string {
  if (account.role !== "patient") {
    return "#/";
  }
  if (heldHash !== null) {
    return heldHash;
  }
  return siteHref(PATIENT_PAGES.includes(page) ? page : "visits");
}
