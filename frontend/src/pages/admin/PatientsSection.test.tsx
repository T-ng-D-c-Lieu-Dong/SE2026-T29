import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../../api/clinic";
import { ApiError } from "../../api/client";
import { staffVisit } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import type { AdminPatient } from "../../types";
import { PatientsSection } from "./PatientsSection";
import { routeFromHash, sectionHref } from "./sections";

vi.mock("../../api/clinic", () => ({
  fetchAdminPatients: vi.fn(),
  fetchAdminPatient: vi.fn(),
  lockPatient: vi.fn(),
  unlockPatient: vi.fn(),
}));

const mocked = vi.mocked(clinic);
const lan: AdminPatient = {
  id: "p-1",
  full_name: "Trần Thị Lan",
  date_of_birth: "1990-05-17",
  gender: "female",
  phone: "0912345678",
  email: "lan@example.test",
  is_active: true,
  created_at: "2026-12-01T03:00:00+00:00",
  visits: 3,
  last_visit_at: "2026-12-10T02:00:00+00:00",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchAdminPatients.mockResolvedValue({ items: [lan], total: 1, limit: 20, offset: 0 });
  mocked.fetchAdminPatient.mockResolvedValue({
    ...lan,
    history: [
      staffVisit({
        status: "cancelled",
        cancelled_by: "clinic",
        cancel_reason: "Bác sĩ đi hội chẩn",
      }),
      staffVisit({ id: "v-0", status: "completed", booking_code: "OLD12345" }),
    ],
  });
});

describe("PatientsSection list", () => {
  it("lists patients with their visits and links each to their page", async () => {
    renderWithClient(<PatientsSection />);

    const list = within(await screen.findByRole("region", { name: "Bệnh nhân" }));
    const link = await list.findByRole("link", { name: "Trần Thị Lan" });
    expect(link).toHaveAttribute("href", "#/benh-nhan/p-1");
    const row = list.getAllByRole("row")[1];
    expect(row).toHaveTextContent("lan@example.test");
    expect(row).toHaveTextContent("10/12/2026");
    expect(row).toHaveTextContent("Đang dùng");
    expect(list.getByText("1 bệnh nhân")).toBeVisible();
  });

  it("searches once the person stops typing", async () => {
    const user = userEvent.setup();
    renderWithClient(<PatientsSection />);

    const list = within(await screen.findByRole("region", { name: "Bệnh nhân" }));
    await user.type(list.getByLabelText("Tìm bệnh nhân"), "0912");
    await waitFor(() => {
      expect(mocked.fetchAdminPatients).toHaveBeenLastCalledWith("0912", 20, 0);
    });
    expect(mocked.fetchAdminPatients).not.toHaveBeenCalledWith("09", 20, 0);
  });

  it("says when no patient matches", async () => {
    mocked.fetchAdminPatients.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });
    const user = userEvent.setup();
    renderWithClient(<PatientsSection />);

    const list = within(await screen.findByRole("region", { name: "Bệnh nhân" }));
    expect(await list.findByText("Chưa có bệnh nhân nào.")).toBeVisible();
    await user.type(list.getByLabelText("Tìm bệnh nhân"), "không ai");
    expect(await list.findByText("Không có bệnh nhân nào khớp.")).toBeVisible();
  });
});

describe("PatientsSection one patient", () => {
  it("shows the profile and the visit history, with why the clinic cancelled", async () => {
    renderWithClient(<PatientsSection patientId="p-1" />);

    const profile = within(await screen.findByRole("region", { name: "Trần Thị Lan" }));
    expect(profile.getByText("lan@example.test")).toBeVisible();
    expect(profile.getByText(/sinh 17\/05\/1990/)).toBeVisible();
    const history = within(screen.getByRole("region", { name: "Lịch sử khám" }));
    const rows = history.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Phòng khám huỷ");
    expect(rows[1]).toHaveTextContent("Lý do: Bác sĩ đi hội chẩn");
    expect(rows[2]).toHaveTextContent("OLD12345");
    expect(screen.getByRole("link", { name: "Danh sách bệnh nhân" })).toHaveAttribute(
      "href",
      "#/benh-nhan",
    );
    expect(mocked.fetchAdminPatient).toHaveBeenCalledWith("p-1");
  });

  it("locks the account after confirming, and unlocks it", async () => {
    mocked.lockPatient.mockResolvedValue({ ...lan, is_active: false });
    mocked.unlockPatient.mockResolvedValue(lan);
    const user = userEvent.setup();
    renderWithClient(<PatientsSection patientId="p-1" />);

    const profile = within(await screen.findByRole("region", { name: "Trần Thị Lan" }));
    await user.click(profile.getByRole("button", { name: "Khoá tài khoản" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Khoá tài khoản của Trần Thị Lan?" }),
    );
    expect(dialog.getByText(/bị đăng xuất ngay/)).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Khoá tài khoản" }));

    expect(await profile.findByRole("status")).toHaveTextContent(
      "Đã khoá tài khoản của Trần Thị Lan. Bệnh nhân đã bị đăng xuất.",
    );
    expect(mocked.lockPatient).toHaveBeenCalledWith("p-1");
    expect(profile.getByText("Đã khoá")).toBeVisible();

    await user.click(profile.getByRole("button", { name: "Mở khoá tài khoản" }));
    expect(await profile.findByText("Đã mở khoá tài khoản của Trần Thị Lan.")).toBeVisible();
    expect(profile.getByText("Đang dùng")).toBeVisible();
  });

  it("says when the patient does not exist", async () => {
    mocked.fetchAdminPatient.mockRejectedValue(
      new ApiError("Request failed", { status: 404, detail: "Patient was not found" }),
    );
    renderWithClient(<PatientsSection patientId="p-x" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy bệnh nhân này.");
  });
});

describe("admin routes", () => {
  it("reads a patient's page from the hash", () => {
    expect(routeFromHash("#/benh-nhan/p-1")).toEqual({ section: "benh-nhan", path: ["p-1"] });
    expect(routeFromHash("#/benh-nhan")).toEqual({ section: "benh-nhan", path: [] });
    expect(routeFromHash("#/khong-co/p-1")).toEqual({ section: "bac-si", path: [] });
    expect(sectionHref("benh-nhan", "a b")).toBe("#/benh-nhan/a%20b");
  });
});
