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
 * Creates this run's doctor, in a room of the run, open around the clock so the tests never depend on the hour they
 * run at, and the doctor's account; no receptionist, the doctor checks patients in. Names carry
 * the run id, so runs never share data on a database that is kept between runs.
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

    // A room for this run's doctor, as the Phòng khám section adds one.
    const room = await admin.post("/api/admin/rooms", {
      data: { code: `P.E2E-${runId}`.slice(0, 40), name: "E2E", floor: 1 },
    });
    await expectOk(room);
    const roomBody = (await room.json()) as { id: string; code: string };

    // The doctor comes with the account they sign in with, as on the administration page.
    const doctorUser = {
      email: `e2e-doctor-${runId}@example.test`,
      password: randomBytes(12).toString("base64url"),
    };
    const doctor = await admin.post("/api/admin/doctors", {
      data: {
        specialty_id: specialtyBody.id,
        full_name: `Bác sĩ E2E ${runId}`,
        title: "BS",
        room_id: roomBody.id,
        slot_minutes: 30,
        working_hours: AROUND_THE_CLOCK,
        account: doctorUser,
      },
    });
    await expectOk(doctor);
    const doctorBody = (await doctor.json()) as { id: string; full_name: string };

    const state: ClinicState = {
      runId,
      specialty: { id: specialtyBody.id, name: specialtyBody.name },
      room: { id: roomBody.id, code: roomBody.code },
      doctor: { id: doctorBody.id, label: `BS ${doctorBody.full_name}` },
      doctorUser,
    };
    mkdirSync(dirname(CLINIC_STATE_FILE), { recursive: true });
    writeFileSync(CLINIC_STATE_FILE, JSON.stringify(state, null, 2));
  } finally {
    await admin.dispose();
  }
}
