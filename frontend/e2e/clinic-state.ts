import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** What global-setup.ts created for this run: a doctor open around the clock and staff accounts. */
export interface ClinicState {
  runId: string;
  specialty: { id: string; name: string };
  doctor: { id: string; label: string };
  receptionist: { email: string; password: string };
  doctorUser: { email: string; password: string };
}

export const CLINIC_STATE_FILE = fileURLToPath(new URL("./.state/clinic.json", import.meta.url));

export function readClinic(): ClinicState {
  return JSON.parse(readFileSync(CLINIC_STATE_FILE, "utf8")) as ClinicState;
}

export function adminCredentials(): { email: string; password: string } {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD must name an admin account of the stack under test. " +
        "Create one with: docker compose exec backend python -m app.cli create-staff --role admin " +
        "--email <email> --full-name 'E2E Admin' (README: E2E).",
    );
  }
  return { email, password };
}
