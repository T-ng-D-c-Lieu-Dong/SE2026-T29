import { expect, test } from "@playwright/test";
import { readClinic } from "./clinic-state";
import {
  bookFirstSlot,
  dateInBookingZone,
  openDoctorDay,
  registerPatient,
  signIn,
  visitsTable,
} from "./helpers";

test("không cần lễ tân: bác sĩ ghi nhận bệnh nhân đến, thấy lý do khám và đánh dấu đã khám", async ({
  browser,
  request,
}) => {
  const clinic = readClinic();
  // The nearest free slot of the doctor, open around the clock, is at most 30 minutes away, well
  // inside the check-in window. Just before midnight it is tomorrow's first one.
  let date = dateInBookingZone(0);
  const today = await request.get(`/api/doctors/${clinic.doctor.id}/slots?date=${date}`);
  if (((await today.json()) as unknown[]).length === 0) {
    date = dateInBookingZone(1);
  }

  const patientContext = await browser.newContext();
  const doctorContext = await browser.newContext();
  try {
    const patientPage = await patientContext.newPage();
    const patient = await registerPatient(patientPage, "E2E Khám trong ngày");
    await openDoctorDay(patientPage, clinic, date);
    const time = await bookFirstSlot(patientPage, "E2E đau đầu ba ngày");

    const doctor = await doctorContext.newPage();
    await signIn(doctor, clinic.doctorUser.email, clinic.doctorUser.password);
    await doctor.getByLabel("Ngày", { exact: true }).fill(date);
    const row = doctor.getByRole("row").filter({ hasText: patient.fullName });
    await expect(row).toContainText(time);
    await expect(row).toContainText("E2E đau đầu ba ngày");
    await expect(row).not.toContainText("0912345678");

    await row.getByRole("button", { name: /^Đã đến/ }).click();
    await expect(doctor.getByRole("status")).toContainText(
      `Đã ghi nhận đến khám: ${patient.fullName}`,
    );
    await expect(row).toContainText("Đã đến");

    await row.getByRole("button", { name: /^Đã khám xong/ }).click();
    await expect(doctor.getByRole("status")).toContainText("Đã ghi nhận khám xong");

    await patientPage.reload();
    await expect(visitsTable(patientPage).getByRole("row").nth(1)).toContainText("Đã khám");
  } finally {
    await patientContext.close();
    await doctorContext.close();
  }
});
