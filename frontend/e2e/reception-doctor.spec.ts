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

test("lễ tân check-in, bác sĩ thấy lý do khám và đánh dấu đã khám", async ({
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
  const receptionContext = await browser.newContext();
  const doctorContext = await browser.newContext();
  try {
    const patientPage = await patientContext.newPage();
    const patient = await registerPatient(patientPage, "E2E Khám trong ngày");
    await openDoctorDay(patientPage, clinic, date);
    const time = await bookFirstSlot(patientPage, "E2E đau đầu ba ngày");

    const reception = await receptionContext.newPage();
    await signIn(reception, clinic.receptionist.email, clinic.receptionist.password);
    await expect(reception.getByRole("heading", { level: 1 })).toHaveText("Lịch khám trong ngày");
    await reception.getByLabel("Ngày", { exact: true }).fill(date);
    const receptionRow = reception.getByRole("row").filter({ hasText: patient.fullName });
    await expect(receptionRow).toContainText(time);
    await expect(receptionRow).toContainText("0912345678");
    await expect(receptionRow).not.toContainText("E2E đau đầu");
    await receptionRow.getByRole("button", { name: /^Check-in/ }).click();
    await expect(reception.getByRole("status")).toContainText(`Đã check-in: ${patient.fullName}`);
    await expect(receptionRow).toContainText("Đã đến");

    const doctor = await doctorContext.newPage();
    await signIn(doctor, clinic.doctorUser.email, clinic.doctorUser.password);
    await doctor.getByLabel("Ngày", { exact: true }).fill(date);
    const doctorRow = doctor.getByRole("row").filter({ hasText: patient.fullName });
    await expect(doctorRow).toContainText("E2E đau đầu ba ngày");
    await expect(doctorRow).not.toContainText("0912345678");
    await doctorRow.getByRole("button", { name: /^Đã khám xong/ }).click();
    await expect(doctor.getByRole("status")).toContainText("Đã ghi nhận khám xong");

    await patientPage.reload();
    await expect(visitsTable(patientPage).getByRole("row").nth(1)).toContainText("Đã khám");
  } finally {
    await patientContext.close();
    await receptionContext.close();
    await doctorContext.close();
  }
});
