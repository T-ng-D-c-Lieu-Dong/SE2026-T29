import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../../api/clinic";
import * as doctorApi from "../../api/doctor";
import * as medicalRecords from "../../api/medicalRecords";
import * as prescriptions from "../../api/prescriptions";
import { doctorAccount, staffVisit } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { DoctorExamPage } from "./DoctorExamPage";

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchStaffVisit: vi.fn(),
  fetchDoctorSlots: vi.fn(),
  advanceVisit: vi.fn(),
}));

vi.mock("../../api/doctor", () => ({
  bookDoctorFollowUp: vi.fn(),
}));

vi.mock("../../api/medicalRecords", () => ({
  fetchStaffMedicalRecord: vi.fn(),
  saveMedicalRecord: vi.fn(),
  updateClinicalProfile: vi.fn(),
  fetchDoctorPatientHistory: vi.fn(),
}));

vi.mock("../../api/prescriptions", () => ({
  fetchVisitPrescription: vi.fn(),
}));

vi.mock("../../api/live", () => ({
  fetchNotifications: vi.fn().mockResolvedValue({ items: [], unread_count: 0 }),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

const mockedClinic = vi.mocked(clinic);
const mockedEmr = vi.mocked(medicalRecords);
const mockedRx = vi.mocked(prescriptions);
void doctorApi;

beforeEach(() => {
  vi.clearAllMocks();
  mockedClinic.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mockedClinic.fetchStaffVisit.mockResolvedValue(
    staffVisit({
      id: "v-1",
      status: "in_progress",
      queue_number: 1,
      patient: {
        id: "p-1",
        full_name: "Trần Thị Lan",
        date_of_birth: "1990-05-17",
        gender: "female",
        phone: null,
        allergies: "Penicillin",
        chronic_conditions: "Hen suyễn",
      },
    }),
  );
  mockedRx.fetchVisitPrescription.mockRejectedValue(new Error("none"));
  mockedEmr.fetchStaffMedicalRecord.mockResolvedValue(null);
  mockedEmr.fetchDoctorPatientHistory.mockResolvedValue({
    patient: {
      id: "p-1",
      full_name: "Trần Thị Lan",
      date_of_birth: "1990-05-17",
      gender: "female",
      allergies: "Penicillin",
      chronic_conditions: "Hen suyễn",
      visits_count: 1,
      last_visit_at: null,
    },
    visits: [],
  });
});

describe("DoctorExamPage", () => {
  it("shows allergy alert banner, saves EMR draft, and asks confirmation when completing without diagnosis", async () => {
    mockedEmr.saveMedicalRecord.mockResolvedValue({
      id: "emr-1",
      appointment_id: "v-1",
      doctor_id: "d-1",
      patient_id: "p-1",
      chief_complaint: "Đau ngực",
      vitals: null,
      clinical_notes: null,
      diagnosis: null,
      treatment_plan: null,
      follow_up_date: null,
      created_at: "2026-12-14T09:00:00+07:00",
      updated_at: "2026-12-14T09:00:00+07:00",
    });
    const user = userEvent.setup();
    renderWithClient(<DoctorExamPage account={doctorAccount} appointmentId="v-1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Dị ứng: Penicillin");
    expect(screen.getByRole("alert")).toHaveTextContent("Bệnh nền: Hen suyễn");

    await user.click(screen.getByRole("button", { name: "Lưu nháp hồ sơ" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Đã lưu hồ sơ khám bệnh.");
    expect(mockedEmr.saveMedicalRecord).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Hoàn tất lượt khám" }));
    expect(
      await screen.findByRole("heading", { name: "Hoàn tất khi chưa nhập chẩn đoán?" }),
    ).toBeVisible();
  });
});
