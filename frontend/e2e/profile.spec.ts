import { expect, test } from "@playwright/test";
import { openSitePage, registerPatient, signIn } from "./helpers";

const NEW_PASSWORD = "e2e-password-2";

test("bệnh nhân sửa hồ sơ, đổi mật khẩu rồi đăng nhập lại bằng mật khẩu mới", async ({ page }) => {
  const patient = await registerPatient(page, "E2E Hồ sơ");
  await openSitePage(page, "Hồ sơ");
  await expect(page.getByLabel("Email đăng nhập")).toHaveValue(patient.email);
  await expect(page.getByLabel("Email đăng nhập")).not.toBeEditable();

  const newName = `${patient.fullName} đã sửa`;
  await page.getByLabel("Họ và tên").fill(newName);
  await page.getByLabel("Số điện thoại").fill("0987 654 321");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("status")).toContainText("Đã lưu thông tin của bạn.");
  await expect(page.getByTestId("account")).toContainText(newName);
  // Loaded again, the page shows what the server kept.
  await page.reload();
  await expect(page.getByLabel("Họ và tên")).toHaveValue(newName);
  await expect(page.getByLabel("Số điện thoại")).toHaveValue("0987654321");

  // A wrong current password is refused, and the patient stays signed in.
  await page.getByLabel("Mật khẩu hiện tại").fill("not-the-password");
  await page.getByLabel("Mật khẩu mới (ít nhất 8 ký tự)").fill(NEW_PASSWORD);
  await page.getByLabel("Nhập lại mật khẩu mới").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Đổi mật khẩu" }).click();
  await expect(page.getByRole("alert")).toContainText("Mật khẩu hiện tại không đúng.");
  await expect(page.getByTestId("account")).toContainText(newName);

  await page.getByLabel("Mật khẩu hiện tại").fill(patient.password);
  await page.getByRole("button", { name: "Đổi mật khẩu" }).click();
  await expect(page.getByRole("status")).toContainText("Đã đổi mật khẩu.");

  await page.getByRole("button", { name: "Đăng xuất" }).click();
  // Signed out, the page goes home; only then to the sign-in form.
  await expect(page.getByRole("link", { name: "Đăng nhập" })).toBeVisible();
  await signIn(page, patient.email, NEW_PASSWORD);
  await expect(page.getByTestId("account")).toContainText(newName);
});
