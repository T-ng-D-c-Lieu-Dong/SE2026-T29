import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ConflictError } from "../../api/client";
import * as clinic from "../../api/clinic";
import { bookedVisit, cardiologist, patientAccount, SLOT } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { BookingPage } from "./BookingPage";

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchSpecialties: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchDoctorSlots: vi.fn(),
  fetchDoctorAvailableDays: vi.fn(),
  bookVisit: vi.fn(),
}));

const mocked = vi.mocked(clinic);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchSpecialties.mockResolvedValue([
    { id: "s-1", code: "tim-mach", name: "Tim mạch", description: null, is_active: true },
  ]);
  mocked.fetchDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchDoctorAvailableDays.mockResolvedValue([]);
  mocked.fetchDoctorSlots.mockResolvedValue([
    { starts_at: SLOT, ends_at: "2026-12-14T09:40:00+07:00" },
  ]);
});

async function chooseSlot(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await screen.findByRole("option", { name: "Tim mạch" });
  await user.selectOptions(screen.getByLabelText("Chuyên khoa"), "Tim mạch");
  await user.click(await screen.findByRole("button", { name: /ThS\.BS Nguyễn Văn An/ }));
  await user.click(await screen.findByRole("button", { name: "09:20" }));
}
describe("BookingPage", () => {
  it("books the chosen doctor and slot with the reason, then shows the booking code", async () => {
    mocked.bookVisit.mockResolvedValue(bookedVisit);
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    await chooseSlot(user);
    expect(screen.getByText(/ThS\.BS Nguyễn Văn An · P\.201/)).toBeVisible();
    await user.type(screen.getByLabelText("Lý do khám (không bắt buộc)"), "  Đau ngực  ");
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Mã lịch của bạn: K7Q2M9XA");
    expect(mocked.bookVisit.mock.calls[0]?.[0]).toEqual({
      doctor_id: "d-1",
      starts_at: SLOT,
      reason: "Đau ngực",
    });
    expect(mocked.fetchDoctors).toHaveBeenCalledWith("s-1");
    expect(screen.getByRole("link", { name: "Xem lịch của tôi" })).toHaveAttribute(
      "href",
      "#/lich-cua-toi",
    );
  });

  it("drops a slot someone else took and reloads the free slots", async () => {
    mocked.bookVisit.mockRejectedValue(new ConflictError());
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Giờ khám này vừa có người đặt");
    expect(screen.getByRole("button", { name: "Đặt lịch khám" })).toBeDisabled();
    expect(mocked.fetchDoctorSlots.mock.calls.length).toBeGreaterThan(1);
  });

  it("keeps the choice when a rule of the clinic refuses it", async () => {
    mocked.bookVisit.mockRejectedValue(
      new ApiError("Mỗi ngày bạn chỉ đặt được một lịch cho mỗi chuyên khoa.", {
        status: 409,
        code: "specialty_daily_limit",
      }),
    );
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("một lịch cho mỗi chuyên khoa");
    expect(screen.getByRole("button", { name: "09:20" })).toHaveAttribute("aria-pressed", "true");
  });
});
