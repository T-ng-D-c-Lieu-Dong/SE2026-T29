import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import { request, type FullConfig } from "@playwright/test";
import { adminCredentials, CLINIC_STATE_FILE, type ClinicState } from "./clinic-state";

const AROUND_THE_CLOCK = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  start: "00:00",
  end: "24:00",
}));

async function expectOk(response: { ok(): boolean; status(): number; text(): Promise<string> }) {
  if (!response.ok()) {
    throw new Error(`E2E setup: HTTP ${response.status()} ${await response.text()}`);
  }
}

/**
 * Creates this run's doctor, open around the clock so the tests never depend on the hour they
 * run at, and a receptionist and a doctor account. Names carry the run id, so runs never share
 * data on a database that is kept between runs.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL;
  const runId = process.env.E2E_RUN_ID ?? "local";
  const admin = await request.newContext({ baseURL });
  try {
    await expectOk(await admin.post("/api/auth/login", { data: adminCredentials() }));

    const specialty = await admin.post("/api/admin/specialties", {
      data: { code: `e2e-${runId}`.slice(0, 40), name: `E2E Nội khoa ${runId}` },
    });
    await expectOk(specialty);
    const specialtyBody = (await specialty.json()) as { id: string; name: string };

    const doctor = await admin.post("/api/admin/doctors", {
      data: {
        specialty_id: specialtyBody.id,
        full_name: `Bác sĩ E2E ${runId}`,
        title: "BS",
        room: "P.E2E",
        slot_minutes: 30,
        working_hours: AROUND_THE_CLOCK,
      },
    });
    await expectOk(doctor);
    const doctorBody = (await doctor.json()) as { id: string; full_name: string };

    const password = randomBytes(12).toString("base64url");
    const receptionist = { email: `e2e-reception-${runId}@example.test`, password };
    const doctorUser = { email: `e2e-doctor-${runId}@example.test`, password };
    await expectOk(
      await admin.post("/api/admin/staff", {
        data: { ...receptionist, full_name: `Lễ tân E2E ${runId}`, role: "receptionist" },
      }),
    );
    await expectOk(
      await admin.post("/api/admin/staff", {
        data: {
          ...doctorUser,
          full_name: doctorBody.full_name,
          role: "doctor",
          doctor_id: doctorBody.id,
        },
      }),
    );

    const state: ClinicState = {
      runId,
      specialty: { id: specialtyBody.id, name: specialtyBody.name },
      doctor: { id: doctorBody.id, label: `BS ${doctorBody.full_name}` },
      receptionist,
      doctorUser,
    };
    mkdirSync(dirname(CLINIC_STATE_FILE), { recursive: true });
    writeFileSync(CLINIC_STATE_FILE, JSON.stringify(state, null, 2));
  } finally {
    await admin.dispose();
  }
}
