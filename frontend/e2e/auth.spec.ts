import { expect, test } from "@playwright/test";
import { readClinic } from "./clinic-state";
import { registerPatient } from "./helpers";

test("API của bệnh nhân và nhân viên cần đăng nhập; X-User-Id không thay được tài khoản", async ({
  request,
  page,
}) => {
  expect((await request.get("/api/auth/me")).status()).toBe(401);
  expect((await request.get("/api/visits", { headers: { "X-User-Id": "e2e" } })).status()).toBe(
    401,
  );
  expect((await request.get("/api/staff/appointments?date=2030-01-01")).status()).toBe(401);

  // The old API still takes X-User-Id from smoke tests, but never an account's own identity.
  await registerPatient(page, "E2E Danh tính");
  const me = (await (await page.request.get("/api/auth/me")).json()) as { id: string };
  const asAccount = await request.get("/api/appointments", {
    headers: { "X-User-Id": `user:${me.id}` },
  });
  expect(asAccount.status()).toBe(401);
});

test("sai mật khẩu thì ở lại trang đăng nhập; đăng xuất thì phiên hết hiệu lực", async ({
  page,
}) => {
  const clinic = readClinic();
  await page.goto("/#/dang-nhap");
  await page.getByLabel("Email").fill(clinic.doctorUser.email);
  await page.getByLabel("Mật khẩu").fill("not-the-password");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("alert")).toContainText("Email hoặc mật khẩu không đúng.");

  await registerPatient(page);
  // HttpOnly: page scripts cannot read the session.
  expect(await page.evaluate(() => document.cookie)).not.toContain("booking_session");
  expect((await page.request.get("/api/auth/me")).status()).toBe(200);

  await page.getByRole("button", { name: "Đăng xuất" }).click();
  // Signed out, everyone lands on the home page.
  await expect(page.getByRole("link", { name: "Đăng nhập" })).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
});
