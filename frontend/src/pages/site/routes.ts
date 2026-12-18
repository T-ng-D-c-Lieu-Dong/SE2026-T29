import { hashParts } from "../../hashRoute";
import type { Account } from "../../types";

/** The pages of the public site and of a signed-in patient. */
export type SitePage = "home" | "booking" | "visits" | "sign-in";

/** Each page's part of the URL after `#/`; the home page has none. */
const PAGE_HASHES: Record<SitePage, string> = {
  home: "",
  booking: "dat-lich",
  visits: "lich-cua-toi",
  "sign-in": "dang-nhap",
};

/** Pages only a signed-in patient sees; a visitor who opens one is asked to sign in first. */
export const PATIENT_PAGES: readonly SitePage[] = ["booking", "visits"];

export function siteHref(page: SitePage): string {
  return `#/${PAGE_HASHES[page]}`;
}

/** The page a URL hash names; the home page for any hash that names none. */
export function sitePageFromHash(hash: string): SitePage {
  const [id = ""] = hashParts(hash);
  const entry = Object.entries(PAGE_HASHES).find(([, value]) => value === id);
  return entry ? (entry[0] as SitePage) : "home";
}

/** Where to go once signed in on a page: a patient stays on a patient page they were sent to sign
 * in from, and otherwise goes to their visits; staff go to their own page, which has no hash. */
export function hashAfterSignIn(account: Account, page: SitePage): string {
  if (account.role !== "patient") {
    return "#/";
  }
  return siteHref(PATIENT_PAGES.includes(page) ? page : "visits");
}
