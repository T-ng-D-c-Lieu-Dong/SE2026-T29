import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../../api/clinic";
import * as prescriptions from "../../api/prescriptions";
import { bookedVisit, patientAccount, prescription } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { MyVisitsPage } from "./MyVisitsPage";

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
  listVisits: vi.fn(),
  updateVisit: vi.fn(),
  cancelVisit: vi.fn(),
  fetchDoctorSlots: vi.fn(),
  fetchDoctorAvailableDays: vi.fn(),
}));

vi.mock("../../api/prescriptions", () => ({ fetchMyPrescription: vi.fn() }));

const mocked = vi.mocked(clinic);
const mockedPrescriptions = vi.mocked(prescriptions);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.listVisits.mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
  mocked.cancelVisit.mockResolvedValue(undefined);
});

describe("MyVisitsPage", () => {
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
    renderWithClient(<MyVisitsPage account={patientAccount} />);

    const table = await screen.findByRole("table", { name: "Lịch khám của tôi" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("K7Q2M9XA");
    expect(rows[0]).toHaveTextContent("Đã đặt");
    expect(rows[0]).toHaveTextContent("Huỷ/đổi đến 14/12/2026 07:20");
    expect(rows[1]).toHaveTextContent("Đã khám");
    expect(within(rows[1]).queryByRole("button", { name: /Huỷ lịch/ })).toBeNull();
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
    renderWithClient(<MyVisitsPage account={patientAccount} />);

    const row = (await screen.findAllByRole("row"))[1];
    expect(row).toHaveTextContent("Đã quá hạn huỷ/đổi. Gọi phòng khám nếu không đến được.");
    expect(within(row).queryByRole("button", { name: /Huỷ lịch/ })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Đổi lịch" })).toBeNull();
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
    renderWithClient(<MyVisitsPage account={patientAccount} />);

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
    renderWithClient(<MyVisitsPage account={patientAccount} />);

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
