import { expect, test } from "@playwright/test";
import { readClinic } from "./clinic-state";
import { dateInBookingZone, dayChip, openDoctor, signUp, slotList, visitsTable } from "./helpers";

test("khách xem trang chủ và giờ trống chưa cần đăng nhập, đăng ký xong quay lại đúng giờ đã chọn để đặt", async ({
  page,
}) => {
  const clinic = readClinic();
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Thông tin phòng khám" })).toContainText("Hotline");
  // Each specialty lists its doctors, and opens its free slots with no sign-in.
  const teams = page.getByRole("list", { name: "Chuyên khoa và bác sĩ" });
  await expect(teams.getByRole("list", { name: `Bác sĩ ${clinic.specialty.name}` })).toContainText(
    clinic.doctor.label,
  );
  await teams.getByRole("link", { name: clinic.specialty.name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/dat-lich/${clinic.specialty.id}$`));
  // A day no other spec books on.
  await dayChip(page, dateInBookingZone(4)).click();
  await expect(page.getByRole("listitem", { name: clinic.doctor.label })).toContainText(
    clinic.room.code,
  );
  await openDoctor(page, clinic.doctor.label);
  const slot = slotList(page).getByRole("button").first();
  const time = (await slot.innerText()).trim();
  await slot.click();
  await page.getByLabel("Lý do khám (không bắt buộc)").fill("E2E khách đặt lịch");
  await page.getByRole("button", { name: "Đăng nhập để đặt lịch" }).click();

  // Signing up leads back to the same slot, still chosen.
  await expect(page.getByText(`để đặt giờ khám đã chọn: ${time}`)).toBeVisible();
  await signUp(page, "E2E Khách đặt lịch");
  await expect(page).toHaveURL(new RegExp(`#/dat-lich/${clinic.specialty.id}$`));
  await expect(slotList(page).getByRole("button", { name: time, exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("Lý do khám (không bắt buộc)")).toHaveValue("E2E khách đặt lịch");

  await page.getByRole("button", { name: "Đặt lịch khám" }).click();
  await expect(page.getByRole("status")).toContainText("Mã lịch của bạn:");
  await page.getByRole("link", { name: "Xem lịch của tôi" }).click();
  const row = visitsTable(page).getByRole("row").nth(1);
  await expect(row).toContainText(time);
  await expect(row).toContainText(clinic.doctor.label);
});
