import { expect, test } from "@playwright/test";
import { dateInBookingZone, fillBookingForm, openDay, slotList } from "./helpers";

// Same values as security-headers.conf; a policy change has to update both.
const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

test("mọi location của Nginx đều gửi header bảo mật, kể cả response lỗi", async ({ request }) => {
  const index = await request.get("/");
  const script = /<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(await index.text());
  expect(script, "index.html phải tải bundle từ /assets/").not.toBeNull();

  // At least one path per location block: a block with its own add_header inherits none from
  // the server level, so each one has to include the headers again.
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
});

test("UI chạy dưới CSP mà không bị chặn tài nguyên nào", async ({ page }) => {
  await page.addInitScript(() => {
    const blocked: string[] = [];
    Object.assign(window, { cspViolations: blocked });
    document.addEventListener("securitypolicyviolation", (event) => {
      blocked.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });

  await openDay(page, dateInBookingZone(12));
  await expect(page.getByTestId("version-footer")).toContainText("Release");
  await slotList(page).getByRole("button").first().click();
  await fillBookingForm(page, "E2E CSP");

  const violations = await page.evaluate(
    () => (window as unknown as { cspViolations: string[] }).cspViolations,
  );
  expect(violations).toEqual([]);
});
