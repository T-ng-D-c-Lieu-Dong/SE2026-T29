import { randomBytes } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { addDoctor, openAdmin, signInAsAdmin } from "./admin";
import { dateInBookingZone, registerPatient, visitsTable } from "./helpers";

interface AddedMedicine {
  id: string;
  name: string;
}

/** A medicine with some units in stock, added through the admin API. */
async function addMedicine(
  admin: APIRequestContext,
  name: string,
  unit: string,
  stock: number,
): Promise<AddedMedicine> {
  const created = await admin.post("/api/admin/medicines", {
    data: { name, unit, price: 2000 },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { id } = (await created.json()) as { id: string };
  const received = await admin.post(`/api/admin/medicines/${id}/import`, {
    data: { quantity: stock },
  });
  expect(received.ok(), await received.text()).toBeTruthy();
  return { id, name };
}

async function stockOf(admin: APIRequestContext, medicine: AddedMedicine): Promise<number> {
  const medicines = (await (await admin.get("/api/admin/medicines")).json()) as {
    id: string;
    stock: number;
  }[];
  return medicines.find((entry) => entry.id === medicine.id)?.stock ?? -1;
}

test("bác sĩ kê đơn, bệnh nhân xem đơn, quản trị phát thuốc: thiếu thuốc thì không trừ kho", async ({
  browser,
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const doctor = await addDoctor(request, "E2E Kê đơn");
  const suffix = randomBytes(3).toString("hex");
  const plenty = await addMedicine(request, `E2E Amoxicillin ${suffix}`, "viên", 10);
  const scarce = await addMedicine(request, `E2E Siro ho ${suffix}`, "chai", 1);

  // The new doctor works around the clock: the nearest slot is today, or tomorrow just before
  // midnight. Either way it is inside the check-in window.
  let date = dateInBookingZone(0);
  let slots = (await (
    await request.get(`/api/doctors/${doctor.id}/slots?date=${date}`)
  ).json()) as {
    starts_at: string;
  }[];
  if (slots.length === 0) {
    date = dateInBookingZone(1);
    slots = (await (await request.get(`/api/doctors/${doctor.id}/slots?date=${date}`)).json()) as {
      starts_at: string;
    }[];
  }

  const patientContext = await browser.newContext();
  const doctorContext = await browser.newContext();
  try {
    const patientPage = await patientContext.newPage();
    const patient = await registerPatient(patientPage, "E2E Đơn thuốc");
    const booked = await patientPage.request.post("/api/visits", {
      data: { doctor_id: doctor.id, starts_at: slots[0]?.starts_at, reason: "E2E ho, sốt" },
    });
    expect(booked.ok(), await booked.text()).toBeTruthy();
    const { id: visitId } = (await booked.json()) as { id: string };

    // The doctor's steps before the prescription are covered by doctor-visit.spec.ts.
    const signedIn = await doctorContext.request.post("/api/auth/login", { data: doctor.account });
    expect(signedIn.ok(), await signedIn.text()).toBeTruthy();
    for (const step of ["check-in", "start", "complete"]) {
      const done = await doctorContext.request.post(`/api/staff/appointments/${visitId}/${step}`);
      expect(done.ok(), await done.text()).toBeTruthy();
    }

    const doctorPage = await doctorContext.newPage();
    await doctorPage.goto("/");
    await doctorPage.getByLabel("Ngày", { exact: true }).fill(date);
    const row = doctorPage.getByRole("row").filter({ hasText: patient.fullName });
    await row.getByRole("link", { name: "Xem hồ sơ" }).click();
    await doctorPage.getByRole("button", { name: "Kê đơn thuốc" }).click();
    const form = doctorPage.getByRole("dialog", { name: `Kê đơn cho ${patient.fullName}` });
    await form.getByLabel("Chẩn đoán").fill("E2E viêm họng cấp");
    const first = form.getByRole("group", { name: "Thuốc 1" });
    await first.getByRole("combobox", { name: /^Tên thuốc/ }).selectOption(plenty.id);
    await first.getByLabel("Số lượng").fill("4");
    await first.getByLabel("Cách dùng").fill("Uống 1 viên sau ăn");
    await form.getByRole("button", { name: "Thêm thuốc" }).click();
    const second = form.getByRole("group", { name: "Thuốc 2" });
    await second.getByRole("combobox", { name: /^Tên thuốc/ }).selectOption(scarce.id);
    await second.getByLabel("Số lượng").fill("3");
    await form.getByRole("button", { name: "Lưu đơn thuốc" }).click();
    await expect(doctorPage.getByRole("status")).toContainText("Đã lưu đơn thuốc");
    await expect(doctorPage.getByRole("button", { name: /Sửa \/ Xem đơn thuốc/ })).toBeVisible();

    await patientPage.reload();
    const visit = visitsTable(patientPage).getByRole("row").nth(1);
    await expect(visit).toContainText("Chờ phát thuốc");

    await openAdmin(page, "don-thuoc");
    await page.getByLabel("Tìm đơn").fill(patient.fullName);
    await page.getByRole("button", { name: `Xem đơn của ${patient.fullName}` }).click();
    const detail = page.getByRole("dialog", { name: `Đơn thuốc của ${patient.fullName}` });
    await expect(detail.getByRole("row").filter({ hasText: scarce.name })).toContainText("Thiếu");
    await detail.getByRole("button", { name: "Đã phát thuốc" }).click();
    await expect(detail.getByRole("alert")).toContainText(
      `Không đủ thuốc để phát: ${scarce.name} cần 3, còn 1 chai`,
    );
    // Nothing came off the stock, not even the medicine there was enough of.
    expect(await stockOf(request, plenty)).toBe(10);

    const received = await request.post(`/api/admin/medicines/${scarce.id}/import`, {
      data: { quantity: 5 },
    });
    expect(received.ok(), await received.text()).toBeTruthy();
    await detail.getByRole("button", { name: "Đã phát thuốc" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: `Đã phát thuốc cho ${patient.fullName}.` }),
    ).toBeVisible();
    expect(await stockOf(request, plenty)).toBe(6);
    expect(await stockOf(request, scarce)).toBe(3);
    await page.getByRole("tab", { name: "Đã phát" }).click();
    await expect(
      page.getByRole("table", { name: "Đơn đã phát" }).getByRole("row").nth(1),
    ).toContainText(patient.fullName);

    await patientPage.reload();
    await expect(visit).toContainText("Đã phát thuốc");
    await visit.getByRole("button", { name: /^Xem đơn thuốc/ }).click();
    const mine = patientPage.getByRole("dialog", { name: /^Đơn thuốc lần khám/ });
    await expect(mine).toContainText("E2E viêm họng cấp");
    await expect(mine).toContainText(plenty.name);
    await expect(mine).toContainText("Uống 1 viên sau ăn");
  } finally {
    await patientContext.close();
    await doctorContext.close();
  }
});
