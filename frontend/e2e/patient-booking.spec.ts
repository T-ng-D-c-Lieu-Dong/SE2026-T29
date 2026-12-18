import { expect, test } from "@playwright/test";
import { readClinic } from "./clinic-state";
import {
  bookFirstSlot,
  dateInBookingZone,
  openDoctorDay,
  registerPatient,
  slotList,
  visitsTable,
} from "./helpers";

test("@smoke bệnh nhân đăng ký, đặt lịch khám có mã lịch rồi huỷ được", async ({ page }) => {
  const clinic = readClinic();
  await registerPatient(page);
  await expect(page.getByTestId("version-footer")).toContainText("Release");

  await openDoctorDay(page, clinic, dateInBookingZone(6));
  const time = await bookFirstSlot(page, "E2E khám tổng quát");

  const code = /Mã lịch của bạn: ([A-Z0-9]{8})/.exec(
    (await page.getByRole("status").innerText()) ?? "",
  )?.[1];
  expect(code, "thông báo phải có mã lịch 8 ký tự").toBeDefined();
  // The slot is no longer offered to anyone.
  await expect(slotList(page).getByRole("button", { name: time, exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: "Xem lịch của tôi" }).click();
  const row = visitsTable(page)
    .getByRole("row")
    .filter({ hasText: code ?? "" });
  await expect(row).toContainText(time);
  await expect(row).toContainText(clinic.doctor.label);
  await expect(row).toContainText("Đã đặt");

  await row.getByRole("button", { name: /Huỷ lịch khám lúc/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xác nhận huỷ" }).click();
  await expect(page.getByRole("status")).toContainText("Đã huỷ lịch khám.");
  await expect(row).toContainText("Đã huỷ");
  await expect(row.getByRole("button", { name: /Huỷ lịch/i })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Đổi lịch" })).toHaveCount(0);
});
