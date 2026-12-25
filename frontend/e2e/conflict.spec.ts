import { expect, test } from "@playwright/test";
import { readClinic } from "./clinic-state";
import { dateInBookingZone, openDoctorDay, registerPatient, slotList } from "./helpers";

test("hai bệnh nhân chọn cùng một giờ: người thứ hai được báo giờ đã có người đặt", async ({
  browser,
}) => {
  const clinic = readClinic();
  const date = dateInBookingZone(5);
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext();
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();

  try {
    await registerPatient(first, "E2E Người thứ nhất");
    await registerPatient(second, "E2E Người thứ hai");
    await openDoctorDay(first, clinic, date);
    await openDoctorDay(second, clinic, date);

    const time = (
      await slotList(first).locator("button:not([disabled])").first().innerText()
    ).trim();
    await slotList(first).getByRole("button", { name: time, exact: true }).click();
    await first.getByRole("button", { name: "Đặt lịch khám" }).click();
    await expect(first.getByRole("status")).toContainText("Mã lịch của bạn:");

    // Second patient tries to grab the exact slot that was just booked; the real-time slot hold
    // immediately rejects it with 409 and refreshes the slot map.
    await slotList(second).getByRole("button", { name: time, exact: true }).click();
    await expect(second.getByRole("alert")).toContainText("Giờ khám này vừa có người đặt");
    await expect(second.getByRole("status")).toHaveCount(0);
    // The page reloads the slot map and the taken slot is no longer selectable.
    await expect(slotList(second).getByRole("button", { name: time, exact: true })).toHaveCount(0);
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});
