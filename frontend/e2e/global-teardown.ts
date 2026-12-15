import { request, type FullConfig } from "@playwright/test";
import { adminCredentials, readClinic } from "./clinic-state";

/** Takes this run's doctor off the catalog as the administration page does (their account
 * goes or is disabled with them) and hides the specialty, so neither shows to real users. */
export default async function globalTeardown(config: FullConfig): Promise<void> {
  const clinic = readClinic();
  const admin = await request.newContext({ baseURL: config.projects[0]?.use.baseURL });
  try {
    await admin.post("/api/auth/login", { data: adminCredentials() });
    await admin.delete(`/api/admin/doctors/${clinic.doctor.id}`);
    await admin.patch(`/api/admin/specialties/${clinic.specialty.id}`, {
      data: { is_active: false },
    });
  } finally {
    await admin.dispose();
  }
}
