import { randomBytes } from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { adminCredentials, readClinic } from "./clinic-state";
import { uniqueName } from "./helpers";

export const AROUND_THE_CLOCK = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  start: "00:00",
  end: "24:00",
}));

export interface AddedDoctor {
  id: string;
  label: string;
  account: { email: string; password: string };
}

/** A doctor of this run's specialty, with an account, added through the admin API. */
export async function addDoctor(admin: APIRequestContext, prefix: string): Promise<AddedDoctor> {
  const fullName = uniqueName(prefix);
  const account = {
    email: `e2e-remove-${randomBytes(5).toString("hex")}@example.test`,
    password: randomBytes(12).toString("base64url"),
  };
  const response = await admin.post("/api/admin/doctors", {
    data: {
      specialty_id: readClinic().specialty.id,
      full_name: fullName,
      title: "BS",
      slot_minutes: 30,
      working_hours: AROUND_THE_CLOCK,
      account,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  const { id } = (await response.json()) as { id: string };
  return { id, label: `BS ${fullName}`, account };
}

/** Signs the API context in as the administrator and hands its session to the page: one sign-in,
 * since an E2E run has a small budget of them (nginx.conf, auth_attempts). */
export async function signInAsAdmin(page: Page, request: APIRequestContext): Promise<void> {
  const login = await request.post("/api/auth/login", { data: adminCredentials() });
  expect(login.ok(), await login.text()).toBeTruthy();
  await page.context().addCookies((await request.storageState()).cookies);
  await page.goto("/");
  await expect(page.getByTestId("account")).toContainText("Quản trị");
}
