import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openAdmin, signInAsAdmin } from "./admin";

test("quản trị thêm thuốc, thấy cảnh báo hết thuốc, nhập kho, kiểm kho và xem lịch sử", async ({
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const name = `E2E Paracetamol ${randomBytes(3).toString("hex")}`;
  const label = `${name} 500 mg`;
  await openAdmin(page, "nha-thuoc");

  const form = page.getByRole("region", { name: "Thêm thuốc" });
  await form.getByLabel("Tên thuốc").fill(name);
  await form.getByLabel("Hàm lượng (không bắt buộc)").fill("500 mg");
  await form.getByLabel("Giá mỗi đơn vị (đ)").fill("1500");
  await form.getByRole("button", { name: "Thêm thuốc" }).click();
  await expect(form.getByRole("status")).toContainText(`Đã thêm thuốc ${label}.`);

  // A new medicine has no stock: it is out, and the section says so.
  await expect(page.getByText(/thuốc sắp hết hoặc đã hết/)).toBeVisible();
  const catalog = page.getByRole("region", { name: "Danh mục thuốc" });
  await catalog.getByLabel("Tìm thuốc").fill(name);
  const row = catalog.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("Hết thuốc");

  await catalog.getByRole("button", { name: `Nhập kho ${label}` }).click();
  const received = page.getByRole("dialog", { name: `Nhập kho ${label}` });
  await received.getByLabel("Số lượng nhập (viên)").fill("50");
  await received.getByLabel("Ghi chú (không bắt buộc)").fill("E2E phiếu nhập");
  await received.getByRole("button", { name: "Nhập kho" }).click();
  await expect(catalog.getByRole("status")).toHaveText(
    `Đã nhập 50 viên ${label}. Tồn kho: 50 viên.`,
  );
  await expect(row).not.toContainText("Hết thuốc");

  await catalog.getByRole("button", { name: `Kiểm kho ${label}` }).click();
  const counted = page.getByRole("dialog", { name: `Kiểm kho ${label}` });
  await counted.getByLabel("Tồn thực tế (viên)").fill("48");
  await counted.getByLabel("Lý do chênh lệch").fill("E2E vỡ 2 viên");
  await counted.getByRole("button", { name: "Lưu kiểm kho" }).click();
  await expect(catalog.getByRole("status")).toHaveText(`Đã kiểm kho ${label}: còn 48 viên (−2).`);

  await page.getByRole("tab", { name: "Lịch sử nhập xuất" }).click();
  const history = page.getByRole("region", { name: "Lịch sử nhập xuất" });
  // The label holds the options' text too, and "Phát thuốc" is in the other filter's.
  await history.getByRole("combobox", { name: /^Thuốc/ }).selectOption({ label });
  const rows = history.getByRole("row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText("Kiểm kho");
  await expect(rows.nth(1)).toContainText("−2 viên");
  await expect(rows.nth(1)).toContainText("E2E vỡ 2 viên");
  await expect(rows.nth(2)).toContainText("Nhập kho");
  await expect(rows.nth(2)).toContainText("+50 viên");
});
