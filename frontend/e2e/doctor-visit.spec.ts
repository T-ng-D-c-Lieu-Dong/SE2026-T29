import { expect, test } from "@playwright/test";
import { readClinic } from "./clinic-state";
import {
  bookFirstSlot,
  dateInBookingZone,
  openDoctorDay,
  openSitePage,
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

    // Start exam -> fill diagnosis -> complete exam in Doctor Portal
    await row.getByRole("button", { name: "Gọi vào khám" }).click();
    await expect(doctor.getByRole("heading", { name: "Hồ sơ khám (EMR)" })).toBeVisible();
    await doctor.getByLabel("Chẩn đoán").fill("Đau đầu căng thẳng");
    await doctor.getByRole("button", { name: "Hoàn tất lượt khám" }).click();
    await expect(doctor.getByRole("heading", { name: "Hàng đợi trong ngày" })).toBeVisible();

    await openSitePage(patientPage, "Lịch của tôi");
    await expect(visitsTable(patientPage).getByRole("row").nth(1)).toContainText("Đã khám");
  } finally {
    await patientContext.close();
    await doctorContext.close();
  }
});

test("bác sĩ thấy những ngày sắp tới có lịch, mở xem được nhưng chưa ghi nhận được", async ({
  browser,
}) => {
  const clinic = readClinic();
  // A day no other spec books on, so this run's doctor has exactly this one visit there.
  const date = dateInBookingZone(9);
  const [, month, day] = date.split("-");

  const patientContext = await browser.newContext();
  const doctorContext = await browser.newContext();
  try {
    const patientPage = await patientContext.newPage();
    const patient = await registerPatient(patientPage, "E2E Khám tuần sau");
    await openDoctorDay(patientPage, clinic, date);
    const time = await bookFirstSlot(patientPage, "E2E tái khám tuần sau");

    const doctor = await doctorContext.newPage();
    await signIn(doctor, clinic.doctorUser.email, clinic.doctorUser.password);
    await doctor
      .getByRole("list", { name: "Ngày có lịch" })
      .getByRole("button", { name: new RegExp(`${day}/${month}(/\\d{4})?: 1 lịch$`) })
      .click();

    await expect(doctor.getByLabel("Ngày", { exact: true })).toHaveValue(date);
    const row = doctor.getByRole("row").filter({ hasText: patient.fullName });
    await expect(row).toContainText(time);
    await expect(row).toContainText("E2E tái khám tuần sau");
    await expect(row.getByRole("button")).toHaveCount(0);
    await expect(doctor.getByText(/Ngày chưa tới: chỉ xem lịch/)).toBeVisible();
  } finally {
    await patientContext.close();
    await doctorContext.close();
  }
});
