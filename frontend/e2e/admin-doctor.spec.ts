import { randomBytes } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { adminCredentials, readClinic } from "./clinic-state";
import { dateInBookingZone, registerPatient, uniqueName, visitsTable } from "./helpers";

const AROUND_THE_CLOCK = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  start: "00:00",
  end: "24:00",
}));

interface AddedDoctor {
  id: string;
  label: string;
  account: { email: string; password: string };
}

/** A doctor of this run's specialty, with an account, added through the admin API. */
async function addDoctor(admin: APIRequestContext, prefix: string): Promise<AddedDoctor> {
  const fullName = uniqueName(prefix);
  const account = {
    email: `e2e-remove-${randomBytes(5).toString("hex")}@example.test`,
    password: randomBytes(12).toString("base64url"),
  };
  const response = await admin.post("/api/admin/doctors", {
    data: {
      specialty_id: readClinic().specialty.id,
      full_name: fullName,
      title: "BS",
      slot_minutes: 30,
      working_hours: AROUND_THE_CLOCK,
      account,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  const { id } = (await response.json()) as { id: string };
  return { id, label: `BS ${fullName}`, account };
}

/** Signs the API context in as the administrator and hands its session to the page: one sign-in,
 * since an E2E run has a small budget of them (nginx.conf, auth_attempts). */
async function signInAsAdmin(page: Page, request: APIRequestContext): Promise<void> {
  const login = await request.post("/api/auth/login", { data: adminCredentials() });
  expect(login.ok(), await login.text()).toBeTruthy();
  await page.context().addCookies((await request.storageState()).cookies);
  await page.goto("/");
  await expect(page.getByTestId("account")).toContainText("Quản trị");
}

/** Removes the doctor from the administration page, through its confirmation dialog. */
async function removeOnPage(page: Page, label: string): Promise<void> {
  const roster = page.getByRole("region", { name: "Bác sĩ và lịch làm việc" });
  await roster.getByRole("button", { name: `Xoá bác sĩ ${label}` }).click();
  const dialog = page.getByRole("dialog", { name: `Xoá bác sĩ ${label}?` });
  await dialog.getByRole("button", { name: "Xoá bác sĩ" }).click();
  await expect(dialog).toBeHidden();
}

/** Whether the administrator's staff list still has the doctor's account. */
async function hasAccount(request: APIRequestContext, doctor: AddedDoctor): Promise<boolean> {
  const staff = (await (await request.get("/api/admin/staff")).json()) as { email: string }[];
  return staff.some((member) => member.email === doctor.account.email);
}

test("quản trị tìm, sửa rồi xoá bác sĩ: bác sĩ biến mất cùng tài khoản", async ({
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const doctor = await addDoctor(request, "E2E Bác sĩ chưa có lịch");
  await page.reload();
  const doctorsLink = page
    .getByRole("navigation", { name: "Mục quản trị" })
    .getByRole("link", { name: "Bác sĩ" });
  await doctorsLink.click();
  await expect(page).toHaveURL(/#\/bac-si$/);
  await expect(doctorsLink).toHaveAttribute("aria-current", "page");
  const roster = page.getByRole("region", { name: "Bác sĩ và lịch làm việc" });
  await roster.getByRole("searchbox", { name: "Tìm bác sĩ" }).fill(doctor.label);
  await expect(roster.getByRole("listitem")).toHaveCount(1);

  await roster.getByRole("button", { name: `Sửa bác sĩ ${doctor.label}` }).click();
  const edit = page.getByRole("dialog", { name: `Sửa bác sĩ ${doctor.label}` });
  await edit.getByLabel("Phòng khám").fill("P.E2E");
  await edit.getByRole("button", { name: "Lưu" }).click();
  await expect(roster.getByRole("status")).toHaveText(`Đã cập nhật bác sĩ ${doctor.label}.`);
  await expect(roster.getByRole("listitem")).toContainText("P.E2E");

  await removeOnPage(page, doctor.label);

  await expect(roster.getByRole("status")).toHaveText(`Đã xoá bác sĩ ${doctor.label}.`);
  await expect(roster.getByRole("listitem").filter({ hasText: doctor.label })).toHaveCount(0);
  expect(await hasAccount(request, doctor)).toBe(false);
});

test("xoá bác sĩ đã có lịch khám: bác sĩ biến mất, bệnh nhân thấy lịch do phòng khám huỷ", async ({
  browser,
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const doctor = await addDoctor(request, "E2E Bác sĩ nghỉ việc");

  const patientContext = await browser.newContext();
  try {
    const patientPage = await patientContext.newPage();
    await registerPatient(patientPage, "E2E Bệnh nhân bị huỷ lịch");
    const date = dateInBookingZone(2);
    const slots = (await (
      await patientPage.request.get(`/api/doctors/${doctor.id}/slots?date=${date}`)
    ).json()) as { starts_at: string }[];
    const booked = await patientPage.request.post("/api/visits", {
      data: { doctor_id: doctor.id, starts_at: slots[0]?.starts_at, reason: "E2E tái khám" },
    });
    expect(booked.ok(), await booked.text()).toBeTruthy();

    await page.reload();
    await removeOnPage(page, doctor.label);

    const roster = page.getByRole("region", { name: "Bác sĩ và lịch làm việc" });
    await expect(roster.getByRole("status")).toHaveText(
      `Đã xoá bác sĩ ${doctor.label}. Đã huỷ 1 lịch khám sắp tới.`,
    );
    await expect(roster.getByRole("listitem").filter({ hasText: doctor.label })).toHaveCount(0);
    expect(await hasAccount(request, doctor)).toBe(false);

    // The patient keeps the visit in their history, with its doctor, cancelled by the clinic.
    await patientPage.reload();
    const row = visitsTable(patientPage).getByRole("row").nth(1);
    await expect(row).toContainText("Phòng khám huỷ");
    await expect(row).toContainText(doctor.label);
  } finally {
    await patientContext.close();
  }
});
