import { expect, type Locator, type Page } from "@playwright/test";
import { readClinic, type ClinicState } from "./clinic-state";

export const BOOKING_TIME_ZONE = "Asia/Ho_Chi_Minh";

// Same values as security-headers.conf; a policy change has to update both.
export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

/** Calendar date (YYYY-MM-DD) a number of days from now, in the booking timezone. */
export function dateInBookingZone(offsetDays: number): string {
  const target = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BOOKING_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(target);
}

export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface Patient {
  fullName: string;
  email: string;
  password: string;
}

/** The site's pages, as the header menu names them. */
export type SitePage = "Trang chủ" | "Đặt lịch" | "Lịch của tôi" | "Hồ sơ";

/** Opens a page of the site from the header menu, as a visitor or a patient would. */
export async function openSitePage(page: Page, name: SitePage): Promise<void> {
  await page
    .getByRole("navigation", { name: "Trang" })
    .getByRole("link", { name, exact: true })
    .click();
}

/** Fills the sign-up form on the page that shows it and sends it, for a new patient. */
export async function signUp(page: Page, namePrefix = "E2E Bệnh nhân"): Promise<Patient> {
  const fullName = uniqueName(namePrefix);
  const runId = process.env.E2E_RUN_ID ?? "local";
  const patient = {
    fullName,
    email: `e2e-${runId}-${Math.random().toString(36).slice(2, 10)}@example.test`,
    password: "e2e-password-1",
  };
  await page.getByRole("tab", { name: "Đăng ký" }).click();
  await page.getByLabel("Họ và tên").fill(patient.fullName);
  await page.getByLabel("Ngày sinh").fill("1990-05-17");
  await page.getByLabel("Giới tính").selectOption("female");
  await page.getByLabel("Số điện thoại").fill("0912345678");
  await page.getByLabel("Email").fill(patient.email);
  await page.getByLabel("Mật khẩu (ít nhất 8 ký tự)").fill(patient.password);
  await page.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(page.getByTestId("account")).toContainText(fullName);
  return patient;
}

/** Signs a new patient up on the sign-in page; the page then shows the patient's visits. */
export async function registerPatient(page: Page, namePrefix = "E2E Bệnh nhân"): Promise<Patient> {
  await page.goto("/#/dang-nhap");
  const patient = await signUp(page, namePrefix);
  await expect(
    page.getByRole("heading", { level: 1, name: `Xin chào, ${patient.fullName}` }),
  ).toBeVisible();
  return patient;
}

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/#/dang-nhap");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByTestId("account")).toBeVisible();
}

/** The free slots of this run's doctor on the booking page's day. */
export function slotList(page: Page, doctorLabel: string = readClinic().doctor.label): Locator {
  return page.getByRole("list", { name: `Giờ trống của ${doctorLabel}` });
}

/** The booking page's chip for a day, YYYY-MM-DD: its name carries the date as 18/12/2026. */
export function dayChip(page: Page, date: string): Locator {
  const [year, month, day] = date.split("-");
  return page
    .getByRole("list", { name: "Ngày khám" })
    .getByRole("button", { name: new RegExp(`\\(${day}/${month}/${year}\\)`) });
}

/** On the booking page, opens a doctor's row of the day on their slots, unless it is open. */
export async function openDoctor(page: Page, doctorLabel: string): Promise<void> {
  const toggle = page
    .getByRole("listitem", { name: doctorLabel, exact: true })
    .getByRole("heading")
    .getByRole("button");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(slotList(page, doctorLabel)).toBeVisible();
}

/** On the booking page: this run's specialty, then a day, then the doctor's slots. */
export async function pickDoctorDay(page: Page, clinic: ClinicState, date: string): Promise<void> {
  await page
    .getByRole("navigation", { name: "Chuyên khoa" })
    .getByRole("link", { name: clinic.specialty.name, exact: true })
    .click();
  await dayChip(page, date).click();
  await openDoctor(page, clinic.doctor.label);
}

/** Opens the booking page from the menu, then picks this run's doctor's day. */
export async function openDoctorDay(page: Page, clinic: ClinicState, date: string): Promise<void> {
  await openSitePage(page, "Đặt lịch");
  await pickDoctorDay(page, clinic, date);
}

export async function bookFirstSlot(page: Page, reason?: string): Promise<string> {
  const slot = slotList(page).getByRole("button").first();
  const time = (await slot.innerText()).trim();
  await slot.click();
  if (reason) {
    await page.getByLabel("Lý do khám (không bắt buộc)").fill(reason);
  }
  await page.getByRole("button", { name: "Đặt lịch khám" }).click();
  await expect(page.getByRole("status")).toContainText("Mã lịch của bạn:");
  return time;
}

export function visitsTable(page: Page): Locator {
  return page.getByRole("table", { name: "Lịch khám của tôi" });
}
