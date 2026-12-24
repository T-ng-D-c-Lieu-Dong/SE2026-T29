import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../api/clinic";
import { cardiologist, staffVisit } from "../test/fixtures";
import { renderWithClient } from "../test/render";
import { WalkInBookingModal } from "./WalkInBookingModal";

vi.mock("../api/clinic", () => ({
  fetchSpecialties: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchDoctorSlots: vi.fn(),
  searchPatientsAtDesk: vi.fn(),
  bookWalkInVisit: vi.fn(),
}));

const mocked = vi.mocked(clinic);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchSpecialties.mockResolvedValue([
    { id: "s-1", code: "tim-mach", name: "Tim mạch", description: null, is_active: true },
  ]);
  mocked.fetchDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchDoctorSlots.mockResolvedValue([
    { starts_at: "2026-12-18T09:00:00+07:00", ends_at: "2026-12-18T09:20:00+07:00" },
  ]);
  mocked.searchPatientsAtDesk.mockResolvedValue([
    {
      id: "p-99",
      full_name: "Phạm Văn Hùng",
      phone: "0909111222",
      date_of_birth: "1988-03-10",
      gender: "male",
      has_account: false,
    },
  ]);
});

describe("WalkInBookingModal", () => {
  it("searches an existing patient and submits a walk-in booking", async () => {
    const created = staffVisit({ id: "v-walkin", booking_code: "WALK0001", queue_number: 3 });
    mocked.bookWalkInVisit.mockResolvedValue(created);
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    renderWithClient(<WalkInBookingModal onSuccess={onSuccess} onClose={vi.fn()} />);

    await user.type(screen.getByLabelText("Tìm theo SĐT hoặc họ tên"), "0909");
    await user.click(await screen.findByRole("button", { name: /Phạm Văn Hùng/ }));

    await user.selectOptions(screen.getByLabelText("Bác sĩ"), cardiologist.id);
    await user.click(await screen.findByRole("button", { name: "09:00" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận đặt lịch" }));

    expect(mocked.bookWalkInVisit.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        patient_id: "p-99",
        doctor_id: cardiologist.id,
        starts_at: "2026-12-18T09:00:00+07:00",
        auto_check_in: true,
      }),
    );
    expect(onSuccess).toHaveBeenCalledWith(created);
  });
});
