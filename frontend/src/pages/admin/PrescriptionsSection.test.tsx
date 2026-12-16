import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import * as prescriptions from "../../api/prescriptions";
import { prescription } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import type { AdminPrescription, AdminPrescriptionSummary } from "../../types";
import { PrescriptionsSection } from "./PrescriptionsSection";

vi.mock("../../api/prescriptions", () => ({
  fetchAdminPrescriptions: vi.fn(),
  fetchAdminPrescription: vi.fn(),
  dispensePrescription: vi.fn(),
}));

const mocked = vi.mocked(prescriptions);
const base = prescription();
const visit = { id: "v-1", booking_code: "K7Q2M9XA", starts_at: "2026-12-14T09:20:00+07:00" };
const summary: AdminPrescriptionSummary = {
  id: "p-1",
  status: "pending",
  visit,
  patient_name: "Trần Thị Lan",
  doctor: base.doctor,
  items: 1,
  total: 15000,
  created_at: base.created_at,
  dispensed_at: null,
};

function detail(inStock: number, overrides: Partial<AdminPrescription> = {}): AdminPrescription {
  return {
    ...base,
    visit,
    patient_name: "Trần Thị Lan",
    items: base.items.map((item) => ({ ...item, in_stock: inStock })),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchAdminPrescriptions.mockImplementation((status) =>
    Promise.resolve({
      items: status === "pending" ? [summary] : [],
      total: status === "pending" ? 1 : 0,
      limit: 20,
      offset: 0,
    }),
  );
});

describe("PrescriptionsSection", () => {
  it("lists the prescriptions waiting for their medicines", async () => {
    const user = userEvent.setup();
    renderWithClient(<PrescriptionsSection />);

    const table = await screen.findByRole("table", { name: "Đơn chờ phát thuốc" });
    // How many medicines the prescription has, not how many units.
    expect(within(table).getByRole("columnheader", { name: "Số loại thuốc" })).toBeVisible();
    const row = within(table).getAllByRole("row")[1];
    expect(row).toHaveTextContent("Trần Thị Lan");
    expect(row).toHaveTextContent("K7Q2M9XA");
    expect(row).toHaveTextContent("ThS.BS Nguyễn Văn An");
    expect(row).toHaveTextContent("15.000");

    await user.click(screen.getByRole("tab", { name: "Đã phát" }));
    expect(await screen.findByText("Chưa phát đơn nào.")).toBeVisible();
    expect(mocked.fetchAdminPrescriptions).toHaveBeenLastCalledWith("dispensed", "", 20, 0);
  });

  it("names the medicines that fall short and changes nothing", async () => {
    mocked.fetchAdminPrescription.mockResolvedValue(detail(4));
    mocked.dispensePrescription.mockRejectedValue(
      new ApiError(
        "Không đủ thuốc để phát: Paracetamol 500 mg cần 10, còn 4 viên. Hãy nhập kho rồi phát lại.",
        { status: 409, code: "stock_short" },
      ),
    );
    const user = userEvent.setup();
    renderWithClient(<PrescriptionsSection />);

    await user.click(await screen.findByRole("button", { name: "Xem đơn của Trần Thị Lan" }));
    const dialog = await screen.findByRole("dialog", { name: "Đơn thuốc của Trần Thị Lan" });
    const row = within(dialog).getAllByRole("row")[1];
    expect(row).toHaveTextContent("Thiếu");
    expect(row).toHaveTextContent("4 viên");
    await user.click(within(dialog).getByRole("button", { name: "Đã phát thuốc" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Paracetamol 500 mg cần 10, còn 4 viên",
    );
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("hands a prescription out and says so", async () => {
    mocked.fetchAdminPrescription.mockResolvedValue(detail(40));
    mocked.dispensePrescription.mockResolvedValue(
      detail(30, { status: "dispensed", dispensed_at: "2026-12-14T03:00:00+00:00" }),
    );
    const user = userEvent.setup();
    renderWithClient(<PrescriptionsSection />);

    await user.click(await screen.findByRole("button", { name: "Xem đơn của Trần Thị Lan" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText("Thiếu")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Đã phát thuốc" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã phát thuốc cho Trần Thị Lan.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocked.dispensePrescription.mock.calls[0]?.[0]).toBe("p-1");
  });
});
