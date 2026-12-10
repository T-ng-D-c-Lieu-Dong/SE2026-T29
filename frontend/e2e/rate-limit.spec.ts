import { expect, test } from "@playwright/test";
import { SECURITY_HEADERS } from "./helpers";

// Same budget as nginx.conf: 20 API requests a second per client address, bursts of 40.
const API_BURST = 40;

// The write budget (10 a minute) is not exhausted here: it refills slowly, so the bookings of a
// run started soon after would fail. Its manual check is in the evidence for the rate limits.
test("Nginx trả 429 dạng JSON khi một địa chỉ gửi dồn request API, rồi cho qua lại", async ({
  request,
}) => {
  const responses = await Promise.all(
    Array.from({ length: API_BURST * 3 }, () => request.get("/api/version")),
  );
  const statuses = responses.map((response) => response.status());
  expect(statuses.every((status) => status === 200 || status === 429)).toBe(true);
  const limited = responses.find((response) => response.status() === 429);
  expect(limited, "vượt burst phải có request bị Nginx trả 429").toBeDefined();

  if (limited) {
    expect(await limited.json()).toEqual({
      detail: "Too many requests from this address, retry later",
      code: "rate_limited",
    });
    const headers = limited.headers();
    expect(headers["content-type"]).toContain("application/json");
    expect(headers["retry-after"]).toBe("10");
    // The 429 comes from a named location with its own add_header, which inherits none.
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect.soft(headers[name], `${name} trên response 429`).toBe(value);
    }
  }

  // The budget refills at 20 a second, so a short pause lets requests through again.
  await expect
    .poll(async () => (await request.get("/api/version")).status(), { timeout: 5_000 })
    .toBe(200);
  // One request through is not a refilled budget: wait until all 40 are back (2 s), so an E2E
  // run or smoke test that starts right after this one does not inherit the flood.
  await new Promise((resolve) => setTimeout(resolve, 2_500));
});
