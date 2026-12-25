import { expect, test } from "@playwright/test";

test("public discovery pages (doctors directory, lookup, sign-in) load cleanly", async ({
  page,
}) => {
  await page.goto("/#/chuyen-gia");
  await expect(page.getByRole("heading", { level: 1, name: /Đội ngũ bác sĩ/ })).toBeVisible();

  await page.goto("/#/tra-cuu");
  await expect(page.getByRole("heading", { level: 1, name: /Tra cứu phiếu khám/ })).toBeVisible();

  await page.goto("/#/dang-nhap");
  await expect(page.getByRole("heading", { level: 1, name: /Đăng nhập/ })).toBeVisible();
});
