import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../api/clinic";
import { cardiologist } from "../test/fixtures";
import { renderWithClient } from "../test/render";
import type { Account } from "../types";
import { AdminPage } from "./AdminPage";

vi.mock("../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchAllDoctors: vi.fn(),
  fetchStaff: vi.fn(),
  createStaff: vi.fn(),
  addTimeOff: vi.fn(),
}));

const mocked = vi.mocked(clinic);
const admin: Account = {
  id: "u-admin",
  email: "admin@example.test",
  full_name: "Quản trị",
  role: "admin",
  patient: null,
  doctor: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchAllDoctors.mockResolvedValue([{ ...cardiologist, has_account: false }]);
  mocked.fetchStaff.mockResolvedValue([]);
});

describe("AdminPage", () => {
  it("creates a doctor account linked to an unlinked doctor", async () => {
    mocked.createStaff.mockResolvedValue({
      id: "u-2",
      email: "an@example.test",
      full_name: "Nguyễn Văn An",
      role: "doctor",
      is_active: true,
      doctor_id: "d-1",
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    await user.type(await screen.findByLabelText("Họ và tên"), "Nguyễn Văn An");
    await user.type(screen.getByLabelText("Email đăng nhập"), "an@example.test");
    await user.selectOptions(screen.getByLabelText("Vai trò"), "Bác sĩ");
    await screen.findByRole("option", { name: "ThS.BS Nguyễn Văn An" });
    await user.selectOptions(screen.getByLabelText("Là bác sĩ"), "ThS.BS Nguyễn Văn An");
    await user.type(screen.getByLabelText("Mật khẩu ban đầu (ít nhất 8 ký tự)"), "doctor-pass-1");
    await user.click(screen.getByRole("button", { name: "Tạo tài khoản" }));

    expect(await screen.findByText("Đã tạo tài khoản Bác sĩ cho an@example.test.")).toBeVisible();
    expect(mocked.createStaff.mock.calls[0]?.[0]).toEqual({
      full_name: "Nguyễn Văn An",
      email: "an@example.test",
      role: "doctor",
      doctor_id: "d-1",
      password: "doctor-pass-1",
    });
  });

  it("records time off in clinic time and says how many visits it cancelled", async () => {
    mocked.addTimeOff.mockResolvedValue({
      id: "t-1",
      doctor_id: "d-1",
      starts_at: "2026-12-15T01:00:00Z",
      ends_at: "2026-12-15T05:00:00Z",
      reason: null,
      cancelled_visits: 2,
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    await screen.findByRole("option", { name: "ThS.BS Nguyễn Văn An — Tim mạch" });
    await user.selectOptions(screen.getByLabelText("Bác sĩ"), "ThS.BS Nguyễn Văn An — Tim mạch");
    await user.type(screen.getByLabelText("Từ"), "2026-12-15T08:00");
    await user.type(screen.getByLabelText("Đến"), "2026-12-15T12:00");
    await user.click(screen.getByRole("button", { name: "Ghi ngày nghỉ" }));

    expect(await screen.findByText(/huỷ 2 lịch khám/)).toBeVisible();
    expect(mocked.addTimeOff).toHaveBeenCalledWith("d-1", {
      starts_at: "2026-12-15T08:00:00+07:00",
      ends_at: "2026-12-15T12:00:00+07:00",
      reason: null,
    });
    expect(screen.getByText(/T2 07:30–11:30/)).toBeVisible();
  });
});
