import { expect, test } from "@playwright/test";
import { signInAsAdmin } from "./admin";
import { registerPatient, signIn } from "./helpers";

test("quản trị tìm bệnh nhân, khoá tài khoản thì bệnh nhân bị đăng xuất, mở khoá thì vào lại được", async ({
  browser,
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const patientContext = await browser.newContext();
  try {
    const patientPage = await patientContext.newPage();
    const patient = await registerPatient(patientPage, "E2E Bệnh nhân bị khoá");

    // Only the hash changes, so reload for the patient who just signed up.
    await page.goto("/#/benh-nhan");
    await page.reload();
    const list = page.getByRole("region", { name: "Bệnh nhân" });
    await list.getByLabel("Tìm bệnh nhân").fill(patient.fullName);
    await expect(list.getByRole("row")).toHaveCount(2);
    await list.getByRole("link", { name: patient.fullName }).click();
    await expect(page).toHaveURL(/#\/benh-nhan\/[0-9a-f-]{36}$/);

    const profile = page.getByRole("region", { name: patient.fullName });
    await expect(profile).toContainText(patient.email);
    await profile.getByRole("button", { name: "Khoá tài khoản" }).click();
    await page
      .getByRole("dialog", { name: `Khoá tài khoản của ${patient.fullName}?` })
      .getByRole("button", { name: "Khoá tài khoản" })
      .click();
    await expect(profile.getByRole("status")).toContainText("Bệnh nhân đã bị đăng xuất.");

    // The patient's session ended with the lock.
    await patientPage.reload();
    await expect(patientPage.getByRole("tab", { name: "Đăng nhập" })).toBeVisible();

    await profile.getByRole("button", { name: "Mở khoá tài khoản" }).click();
    await expect(profile.getByRole("status")).toHaveText(
      `Đã mở khoá tài khoản của ${patient.fullName}.`,
    );
    await signIn(patientPage, patient.email, patient.password);
    await expect(
      patientPage.getByRole("heading", { level: 1, name: `Xin chào, ${patient.fullName}` }),
    ).toBeVisible();
  } finally {
    await patientContext.close();
  }
});
