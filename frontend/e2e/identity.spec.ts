import { expect, test } from "@playwright/test";
import {
  dateInBookingZone,
  fillBookingForm,
  findAppointmentRow,
  openDay,
  slotList,
  submitBooking,
  uniqueName,
} from "./helpers";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("API lịch hẹn từ chối request không có identity", async ({ playwright, baseURL }) => {
  const anonymous = await playwright.request.newContext({ baseURL, extraHTTPHeaders: {} });
  try {
    const list = await anonymous.get("/api/appointments");
    expect(list.status()).toBe(401);
    const create = await anonymous.post("/api/appointments", {
      data: { customer_name: "E2E Anonymous", starts_at: "2030-01-01T10:00:00+07:00" },
    });
    expect(create.status()).toBe(401);
  } finally {
    await anonymous.dispose();
  }
});

test("trình duyệt không được chèn identity vẫn xem và đặt lịch được", async ({
  browser,
  baseURL,
}) => {
  // A real browser sends only what the page sends. The configured test identity hid a UI that
  // never sent X-User-Id, so this context has none.
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: {} });
  const page = await context.newPage();
  const customerName = uniqueName("E2E Trình duyệt thật");

  try {
    const listRequest = page.waitForRequest(
      (request) =>
        request.method() === "GET" && new URL(request.url()).pathname === "/api/appointments",
    );
    await openDay(page, dateInBookingZone(9));
    const userId = await page.evaluate(() => window.localStorage.getItem("booking.userId"));
    expect(userId).toMatch(UUID_V4);
    expect((await listRequest).headers()["x-user-id"]).toBe(userId);

    await slotList(page).getByRole("button").first().click();
    await fillBookingForm(page, customerName);
    await submitBooking(page);
    await expect(page.getByRole("status")).toContainText("Đặt lịch thành công.");

    // The identity survives a reload, so the browser still sees its booking.
    await page.reload();
    const row = await findAppointmentRow(page, customerName);
    await expect(row).toContainText("Đã đặt");
  } finally {
    await context.close();
  }
});
