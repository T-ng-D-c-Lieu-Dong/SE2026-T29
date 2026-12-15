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

/** The doctor's account as the administrator's staff list shows it, if it is still there. */
async function accountOf(
  request: APIRequestContext,
  doctor: AddedDoctor,
): Promise<{ is_active: boolean } | undefined> {
  const staff = (await (await request.get("/api/admin/staff")).json()) as {
    email: string;
    is_active: boolean;
  }[];
  return staff.find((member) => member.email === doctor.account.email);
}

test("quản trị xoá bác sĩ chưa có lịch khám: bác sĩ biến mất cùng tài khoản", async ({
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const doctor = await addDoctor(request, "E2E Bác sĩ chưa có lịch");
  await page.reload();
  const roster = page.getByRole("region", { name: "Bác sĩ và lịch làm việc" });
  await expect(roster).toContainText(doctor.label);

  await removeOnPage(page, doctor.label);

  await expect(roster.getByRole("status")).toHaveText(
    `Đã xoá bác sĩ ${doctor.label} và tài khoản ${doctor.account.email}.`,
  );
  await expect(roster.getByRole("listitem").filter({ hasText: doctor.label })).toHaveCount(0);
  expect(await accountOf(request, doctor)).toBeUndefined();
});

test("quản trị xoá bác sĩ đã có lịch khám: lịch sắp tới bị phòng khám huỷ, tài khoản bị khoá", async ({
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
      `Bác sĩ ${doctor.label} đã có 1 lịch khám nên được giữ lại để lưu lịch sử: ` +
        `đã ngừng nhận lịch, huỷ 1 lịch sắp tới, khoá tài khoản ${doctor.account.email}.`,
    );
    const entry = roster.getByRole("listitem").filter({ hasText: doctor.label });
    await expect(entry).toContainText(`tài khoản ${doctor.account.email} đã khoá`);
    await expect(entry).toContainText("ngừng nhận lịch");

    await patientPage.reload();
    await expect(visitsTable(patientPage).getByRole("row").nth(1)).toContainText("Phòng khám huỷ");
    expect(await accountOf(request, doctor)).toEqual(expect.objectContaining({ is_active: false }));
  } finally {
    await patientContext.close();
  }
});
