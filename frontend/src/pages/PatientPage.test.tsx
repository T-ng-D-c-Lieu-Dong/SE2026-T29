import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ConflictError } from "../api/client";
import * as clinic from "../api/clinic";
import * as prescriptions from "../api/prescriptions";
import { bookedVisit, cardiologist, patientAccount, prescription, SLOT } from "../test/fixtures";
import { renderWithClient } from "../test/render";
import { PatientPage } from "./PatientPage";

vi.mock("../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchSpecialties: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchDoctorSlots: vi.fn(),
  listVisits: vi.fn(),
  bookVisit: vi.fn(),
  cancelVisit: vi.fn(),
}));

vi.mock("../api/prescriptions", () => ({ fetchMyPrescription: vi.fn() }));

const mocked = vi.mocked(clinic);
const mockedPrescriptions = vi.mocked(prescriptions);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchSpecialties.mockResolvedValue([
    { id: "s-1", code: "tim-mach", name: "Tim mạch", description: null, is_active: true },
  ]);
  mocked.fetchDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchDoctorSlots.mockResolvedValue([
    { starts_at: SLOT, ends_at: "2026-12-14T09:40:00+07:00" },
  ]);
  mocked.listVisits.mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
  mocked.cancelVisit.mockResolvedValue(undefined);
});

async function chooseSlot(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await screen.findByRole("option", { name: "Tim mạch" });
  await user.selectOptions(screen.getByLabelText("Chuyên khoa"), "Tim mạch");
  await user.click(await screen.findByRole("button", { name: /ThS\.BS Nguyễn Văn An/ }));
  await user.click(await screen.findByRole("button", { name: "09:20" }));
}

describe("PatientPage", () => {
  it("books the chosen doctor and slot with the reason, then shows the booking code", async () => {
    mocked.bookVisit.mockResolvedValue(bookedVisit);
    const user = userEvent.setup();
    renderWithClient(<PatientPage account={patientAccount} />);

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
  });

  it("drops a slot someone else took and reloads the free slots", async () => {
    mocked.bookVisit.mockRejectedValue(new ConflictError());
    const user = userEvent.setup();
    renderWithClient(<PatientPage account={patientAccount} />);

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
    renderWithClient(<PatientPage account={patientAccount} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("một lịch cho mỗi chuyên khoa");
    expect(screen.getByRole("button", { name: "09:20" })).toHaveAttribute("aria-pressed", "true");
  });

  it("lists the patient's visits and cancels one after confirming", async () => {
    const past = {
      ...bookedVisit,
      id: "v-2",
      booking_code: "PASTCODE",
      status: "completed" as const,
      cancellable_until: null,
    };
    mocked.listVisits.mockResolvedValue({
      items: [bookedVisit, past],
      total: 2,
      limit: 10,
      offset: 0,
    });
    const user = userEvent.setup();
    renderWithClient(<PatientPage account={patientAccount} />);

    const table = await screen.findByRole("table", { name: "Lịch khám của tôi" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("K7Q2M9XA");
    expect(rows[0]).toHaveTextContent("Đã đặt");
    expect(rows[0]).toHaveTextContent("Huỷ được đến 14/12/2026 07:20");
    expect(rows[1]).toHaveTextContent("Đã khám");
    expect(within(rows[1]).queryByRole("button")).toBeNull();
    expect(rows[1]).not.toHaveTextContent("quá hạn huỷ");

    await user.click(within(rows[0]).getByRole("button", { name: /Huỷ lịch khám lúc/ }));
    await user.click(screen.getByRole("button", { name: "Xác nhận huỷ" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã huỷ lịch khám.");
    expect(mocked.cancelVisit.mock.calls[0]?.[0]).toBe("v-1");
  });

  it("says why a booked visit has no cancel button once the deadline passed", async () => {
    mocked.listVisits.mockResolvedValue({
      items: [{ ...bookedVisit, cancellable_until: null }],
      total: 1,
      limit: 10,
      offset: 0,
    });
    renderWithClient(<PatientPage account={patientAccount} />);

    const row = (await screen.findAllByRole("row"))[1];
    expect(row).toHaveTextContent("Đã quá hạn huỷ. Gọi phòng khám nếu không đến được.");
    expect(within(row).queryByRole("button")).toBeNull();
  });

  it("explains a cancellation the clinic made", async () => {
    mocked.listVisits.mockResolvedValue({
      items: [
        { ...bookedVisit, status: "cancelled", cancelled_by: "clinic", cancellable_until: null },
      ],
      total: 1,
      limit: 10,
      offset: 0,
    });
    renderWithClient(<PatientPage account={patientAccount} />);

    expect(await screen.findByText("Phòng khám huỷ")).toBeVisible();
  });

  it("shows the prescription of a finished visit and whether its medicines were handed out", async () => {
    mocked.listVisits.mockResolvedValue({
      items: [
        {
          ...bookedVisit,
          status: "completed",
          cancellable_until: null,
          prescription_status: "dispensed",
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
    });
    mockedPrescriptions.fetchMyPrescription.mockResolvedValue(
      prescription({ status: "dispensed", dispensed_at: "2026-12-14T03:00:00+00:00" }),
    );
    const user = userEvent.setup();
    renderWithClient(<PatientPage account={patientAccount} />);

    const table = await screen.findByRole("table", { name: "Lịch khám của tôi" });
    const row = within(table).getAllByRole("row")[1];
    expect(row).toHaveTextContent("Đã phát thuốc");
    await user.click(within(row).getByRole("button", { name: /^Xem đơn thuốc/ }));

    const dialog = await screen.findByRole("dialog", { name: /^Đơn thuốc lần khám/ });
    expect(await within(dialog).findByText("Paracetamol 500 mg")).toBeVisible();
    expect(dialog).toHaveTextContent("Viêm họng cấp");
    expect(dialog).toHaveTextContent("Uống 1 viên sau ăn · 5 ngày");
    expect(dialog).toHaveTextContent("Tái khám sau 5 ngày");
    expect(mockedPrescriptions.fetchMyPrescription).toHaveBeenCalledWith("v-1");
    await user.click(within(dialog).getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
