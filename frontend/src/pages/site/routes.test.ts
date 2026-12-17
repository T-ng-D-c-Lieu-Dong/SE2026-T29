import { describe, expect, it } from "vitest";
import { doctorAccount, patientAccount } from "../../test/fixtures";
import {
  bookingHref,
  bookingSpecialty,
  hashAfterSignIn,
  siteHref,
  sitePageFromHash,
} from "./routes";

describe("site routes", () => {
  it.each([
    ["", "home"],
    ["#/", "home"],
    ["#/dat-lich", "booking"],
    ["#/dat-lich/s-1", "booking"],
    ["#/lich-cua-toi", "visits"],
    ["#/ho-so", "profile"],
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

  it("reads and links the booking page's specialty", () => {
    expect(bookingHref()).toBe("#/dat-lich");
    expect(bookingHref("s-1")).toBe("#/dat-lich/s-1");
    expect(bookingSpecialty("#/dat-lich/s-1")).toBe("s-1");
    expect(bookingSpecialty("#/dat-lich")).toBe("");
  });

  it("sends a patient back to a held slot, else to the patient page or their visits", () => {
    expect(hashAfterSignIn(patientAccount, "sign-in", "#/dat-lich/s-1")).toBe("#/dat-lich/s-1");
    expect(hashAfterSignIn(patientAccount, "visits")).toBe("#/lich-cua-toi");
    expect(hashAfterSignIn(patientAccount, "profile")).toBe("#/ho-so");
    expect(hashAfterSignIn(patientAccount, "booking")).toBe("#/lich-cua-toi");
    expect(hashAfterSignIn(patientAccount, "sign-in")).toBe("#/lich-cua-toi");
    expect(hashAfterSignIn(doctorAccount, "sign-in", "#/dat-lich")).toBe("#/");
  });
});
