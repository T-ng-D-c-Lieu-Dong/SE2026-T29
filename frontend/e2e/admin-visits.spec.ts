import { expect, test } from "@playwright/test";
import { addDoctor, signInAsAdmin } from "./admin";
import { dateInBookingZone, registerPatient, visitsTable } from "./helpers";

test("quản trị huỷ hộ lịch khám có lý do, bệnh nhân thấy lý do; thêm và xoá ngày nghỉ", async ({
  browser,
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const doctor = await addDoctor(request, "E2E Bác sĩ bận");
  const reason = "E2E bác sĩ đi hội chẩn";

  const patientContext = await browser.newContext();
  try {
    const patientPage = await patientContext.newPage();
    const patient = await registerPatient(patientPage, "E2E Bệnh nhân được báo huỷ");
    const date = dateInBookingZone(2);
    const slots = (await (
      await patientPage.request.get(`/api/doctors/${doctor.id}/slots?date=${date}`)
    ).json()) as { starts_at: string }[];
    const booked = await patientPage.request.post("/api/visits", {
      data: { doctor_id: doctor.id, starts_at: slots[0]?.starts_at },
    });
    expect(booked.ok(), await booked.text()).toBeTruthy();

    // Only the hash changes, so reload for the doctor this test added through the API.
    await page.goto("/#/lich-kham");
    await page.reload();
    const list = page.getByRole("region", { name: "Lịch khám" });
    await list.getByLabel("Bác sĩ").selectOption(doctor.id);
    await expect(list.getByRole("row")).toHaveCount(2);
    await list
      .getByRole("button", { name: new RegExp(`Huỷ lịch của ${patient.fullName}`) })
      .click();
    const dialog = page.getByRole("dialog", { name: "Huỷ lịch khám này?" });
    await dialog.getByLabel(/Lý do/).fill(reason);
    await dialog.getByRole("button", { name: "Huỷ lịch" }).click();
    await expect(list.getByRole("status")).toContainText(`Đã huỷ lịch của ${patient.fullName}`);
    await expect(list.getByRole("row").nth(1)).toContainText("Phòng khám huỷ");

    await page.getByRole("tab", { name: "Lịch đã huỷ" }).click();
    const cancelled = page.getByRole("region", { name: "Lịch đã huỷ" });
    await cancelled.getByLabel("Bác sĩ").selectOption(doctor.id);
    await expect(cancelled.getByRole("row").nth(1)).toContainText("Phòng khám");
    await expect(cancelled.getByRole("row").nth(1)).toContainText(reason);

    // The patient sees that the clinic cancelled, and why.
    await patientPage.reload();
    const row = visitsTable(patientPage).getByRole("row").nth(1);
    await expect(row).toContainText("Phòng khám huỷ");
    await expect(row).toContainText(`Lý do: ${reason}`);
  } finally {
    await patientContext.close();
  }

  await page.getByRole("tab", { name: "Giờ làm và ngày nghỉ" }).click();
  await page.getByLabel("Bác sĩ").selectOption(doctor.id);
  const timeOff = page.getByRole("region", { name: "Ngày nghỉ" });
  await expect(timeOff).toContainText("Không có ngày nghỉ sắp tới.");
  const day = dateInBookingZone(3);
  await timeOff.getByLabel("Nghỉ từ").fill(`${day}T07:00`);
  await timeOff.getByLabel("Đến").fill(`${day}T11:00`);
  await timeOff.getByLabel("Lý do (không bắt buộc)").fill("E2E nghỉ phép");
  await timeOff.getByRole("button", { name: "Thêm ngày nghỉ" }).click();
  await expect(timeOff.getByRole("status")).toHaveText(
    "Đã thêm ngày nghỉ. Không có lịch khám nào bị huỷ.",
  );
  await timeOff.getByRole("button", { name: /^Xoá ngày nghỉ/ }).click();
  await expect(timeOff.getByRole("status")).toHaveText("Đã xoá ngày nghỉ.");
  await expect(timeOff).toContainText("Không có ngày nghỉ sắp tới.");

  // Leave no doctor behind: this one had a visit, so it is kept only for the patient's history.
  const removed = await request.delete(`/api/admin/doctors/${doctor.id}`);
  expect(removed.ok(), await removed.text()).toBeTruthy();
});
