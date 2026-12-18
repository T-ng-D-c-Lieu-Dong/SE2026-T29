import { describe, expect, it } from "vitest";
import { doctorAccount, patientAccount } from "../../test/fixtures";
import { hashAfterSignIn, siteHref, sitePageFromHash } from "./routes";

describe("site routes", () => {
  it.each([
    ["", "home"],
    ["#/", "home"],
    ["#/dat-lich", "booking"],
    ["#/lich-cua-toi", "visits"],
    ["#/dang-nhap", "sign-in"],
    ["#/khong-co", "home"],
    ["#/bac-si", "home"],
  ] as const)("reads %s as the %s page", (hash, page) => {
    expect(sitePageFromHash(hash)).toBe(page);
  });

  it("links each page by its hash", () => {
    expect(siteHref("home")).toBe("#/");
    expect(siteHref("booking")).toBe("#/dat-lich");
  });

  it("keeps a patient on the patient page they signed in for, else opens their visits", () => {
    expect(hashAfterSignIn(patientAccount, "booking")).toBe("#/dat-lich");
    expect(hashAfterSignIn(patientAccount, "visits")).toBe("#/lich-cua-toi");
    expect(hashAfterSignIn(patientAccount, "sign-in")).toBe("#/lich-cua-toi");
    expect(hashAfterSignIn(doctorAccount, "booking")).toBe("#/");
  });
});
