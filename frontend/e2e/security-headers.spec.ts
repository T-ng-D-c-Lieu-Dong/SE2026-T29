import { expect, test } from "@playwright/test";
import { readClinic } from "./clinic-state";
import {
  dateInBookingZone,
  openDoctorDay,
  registerPatient,
  SECURITY_HEADERS,
  slotList,
} from "./helpers";

test("mọi location của Nginx đều gửi header bảo mật, kể cả response lỗi", async ({ request }) => {
  const index = await request.get("/");
  const script = /<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(await index.text());
  expect(script, "index.html phải tải bundle từ /assets/").not.toBeNull();

  // At least one path per location block: a block with its own add_header would inherit none
  // from the server level, so this catches one that slips back in.
  const cases: [path: string, status: number][] = [
    ["/", 200],
    ["/index.html", 200],
    ["/lich-hen/khong-ton-tai", 200],
    ["/favicon.svg", 200],
    [script?.[1] ?? "/assets/", 200],
    ["/assets/khong-ton-tai.js", 404],
    ["/healthz", 200],
    ["/health/live", 200],
    ["/api/version", 200],
    ["/api/khong-ton-tai", 404],
  ];

  for (const [path, status] of cases) {
    const response = await request.get(path);
    expect.soft(response.status(), `status của ${path}`).toBe(status);
    const headers = response.headers();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect.soft(headers[name], `${name} trên ${path}`).toBe(value);
    }
  }

  // Cache-Control comes from a map in nginx.conf: hashed assets forever, the SPA shell never.
  const asset = await request.get(script?.[1] ?? "/assets/");
  expect.soft(asset.headers()["cache-control"]).toContain("immutable");
  const shell = await request.get("/");
  expect.soft(shell.headers()["cache-control"]).toBe("no-cache");
});

test("UI chạy dưới CSP mà không bị chặn tài nguyên nào", async ({ page }) => {
  await page.addInitScript(() => {
    const blocked: string[] = [];
    Object.assign(window, { cspViolations: blocked });
    document.addEventListener("securitypolicyviolation", (event) => {
      blocked.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });

  await registerPatient(page, "E2E CSP");
  await expect(page.getByTestId("version-footer")).toContainText("Release");
  await openDoctorDay(page, readClinic(), dateInBookingZone(12));
  await slotList(page).locator("button:not([disabled])").first().click();
  await page.getByLabel("Lý do khám (không bắt buộc)").fill("E2E CSP");

  const violations = await page.evaluate(
    () => (window as unknown as { cspViolations: string[] }).cspViolations,
  );
  expect(violations).toEqual([]);
});
