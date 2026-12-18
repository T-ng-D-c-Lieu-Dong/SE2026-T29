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
export const PATIENT_PAGES: readonly SitePage[] = ["booking", "visits", "profile"];

export function siteHref(page: SitePage, query?: Record<string, string | undefined>): string {
  const base = `#/${PAGE_HASHES[page]}`;
  if (!query) return base;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/** The page a URL hash names; the home page for any hash that names none. */
export function sitePageFromHash(hash: string): SitePage {
  const cleanHash = hash.split("?")[0] ?? "";
  const [id = ""] = hashParts(cleanHash);
  const entry = Object.entries(PAGE_HASHES).find(([, value]) => value === id);
  return entry ? (entry[0] as SitePage) : "home";
}

export function siteQueryFromHash(hash: string): URLSearchParams {
  const idx = hash.indexOf("?");
  return new URLSearchParams(idx >= 0 ? hash.slice(idx + 1) : "");
}

/** Where to go once signed in on a page: a patient stays on a patient page they were sent to sign
 * in from, and otherwise goes to their visits; staff go to their own page, which has no hash. */
export function hashAfterSignIn(account: Account, page: SitePage): string {
  if (account.role !== "patient") {
    return "#/";
  }
  return siteHref(PATIENT_PAGES.includes(page) ? page : "visits");
}
