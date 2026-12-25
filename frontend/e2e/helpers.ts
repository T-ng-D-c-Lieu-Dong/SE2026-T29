import { expect, type Locator, type Page } from "@playwright/test";
import type { ClinicState } from "./clinic-state";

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
export type SitePage = "Trang chủ" | "Đặt lịch" | "Lịch của tôi";

/** Opens a page of the site from the header menu, as a visitor or a patient would. */
export async function openSitePage(page: Page, name: SitePage): Promise<void> {
  await page
    .getByRole("navigation", { name: "Trang" })
    .getByRole("link", { name, exact: true })
    .click();
}

/** Signs a new patient up through the form; the page then shows the patient's visits. */
export async function registerPatient(page: Page, namePrefix = "E2E Bệnh nhân"): Promise<Patient> {
  const fullName = uniqueName(namePrefix);
  const runId = process.env.E2E_RUN_ID ?? "local";
  const patient = {
    fullName,
    email: `e2e-${runId}-${Math.random().toString(36).slice(2, 10)}@example.test`,
    password: "e2e-password-1",
  };
  await page.goto("/#/dang-nhap");
  await page.getByRole("tab", { name: "Đăng ký" }).click();
  await page.getByLabel("Họ và tên").fill(patient.fullName);
  await page.getByLabel("Ngày sinh").fill("1990-05-17");
  await page.getByLabel("Giới tính").selectOption("female");
  await page.getByLabel("Số điện thoại").fill("0912345678");
  await page.getByLabel("Email").fill(patient.email);
  await page.getByLabel("Mật khẩu (ít nhất 8 ký tự)").fill(patient.password);
  await page.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `Xin chào, ${fullName}` }),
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

export function slotList(page: Page): Locator {
  return page.getByRole("list", { name: "Giờ khám trống" });
}

/** Opens the booking page, picks this run's doctor and a day, and waits for the free slots. */
export async function openDoctorDay(page: Page, clinic: ClinicState, date: string): Promise<void> {
  await openSitePage(page, "Đặt lịch");
  await page.getByLabel("Chuyên khoa").selectOption({ label: clinic.specialty.name });
  await page.getByRole("button", { name: clinic.doctor.label }).click();
  await page.getByLabel("Ngày khám").fill(date);
  await expect(slotList(page)).toBeVisible();
}

export async function bookFirstSlot(page: Page, reason?: string): Promise<string> {
  const slot = slotList(page).locator("button:not([disabled])").first();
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
