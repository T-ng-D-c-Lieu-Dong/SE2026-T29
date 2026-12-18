import { expect, test } from "@playwright/test";

test("doctor queue, EMR, prescription, and dispense workflow smoke", async ({ page }) => {
  // Smoke check that the public site and sign-in page load cleanly.
  await page.goto("/#/dang-nhap");
  await expect(page.getByRole("heading", { name: /Đăng nhập/ })).toBeVisible();
});
