import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../api/clinic";
import { cardiologist } from "../test/fixtures";
import { renderWithClient } from "../test/render";
import type { Account, Specialty } from "../types";
import { AdminPage } from "./AdminPage";

vi.mock("../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchAllDoctors: vi.fn(),
  fetchAdminSpecialties: vi.fn(),
  fetchStaff: vi.fn(),
  createDoctor: vi.fn(),
  createSpecialty: vi.fn(),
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
const heart: Specialty = {
  id: "s-1",
  code: "tim-mach",
  name: "Tim mạch",
  description: null,
  is_active: true,
};
const hiddenChildren: Specialty = {
  id: "s-2",
  code: "nhi-khoa",
  name: "Nhi khoa",
  description: null,
  is_active: false,
};

async function panel(name: string) {
  return within(await screen.findByRole("region", { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchAllDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchAdminSpecialties.mockResolvedValue([heart, hiddenChildren]);
  mocked.fetchStaff.mockResolvedValue([]);
});

describe("AdminPage", () => {
  it("adds a doctor together with the account they sign in with", async () => {
    mocked.createDoctor.mockResolvedValue({
      ...cardiologist,
      id: "d-2",
      account_email: "an@example.test",
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const form = await panel("Thêm bác sĩ");
    await form.findByRole("option", { name: "Tim mạch" });
    // A hidden specialty takes no new doctors.
    expect(form.queryByRole("option", { name: "Nhi khoa" })).toBeNull();
    await user.type(form.getByLabelText("Họ và tên"), " Nguyễn Văn An ");
    await user.type(form.getByLabelText("Học hàm, học vị (không bắt buộc)"), "ThS.BS");
    await user.selectOptions(form.getByLabelText("Chuyên khoa"), "Tim mạch");
    await user.clear(form.getByLabelText("Số phút mỗi lượt khám"));
    await user.type(form.getByLabelText("Số phút mỗi lượt khám"), "20");
    await user.type(form.getByLabelText("Email đăng nhập"), "an@example.test");
    await user.type(form.getByLabelText("Mật khẩu ban đầu (ít nhất 8 ký tự)"), "doctor-pass-1");
    expect(form.getByText(/T2–T6 07:30–11:30 và 13:30–16:30, T7 07:30–11:30/)).toBeVisible();
    await user.click(form.getByRole("button", { name: "Tạo bác sĩ" }));

    expect(
      await form.findByText("Đã tạo bác sĩ ThS.BS Nguyễn Văn An, đăng nhập bằng an@example.test."),
    ).toBeVisible();
    expect(mocked.createDoctor.mock.calls[0]?.[0]).toEqual({
      specialty_id: "s-1",
      full_name: "Nguyễn Văn An",
      title: "ThS.BS",
      room: null,
      slot_minutes: 20,
      account: { email: "an@example.test", password: "doctor-pass-1" },
    });
  });

  it("makes no other accounts and shows the email each doctor signs in with", async () => {
    mocked.fetchAllDoctors.mockResolvedValue([
      cardiologist,
      { ...cardiologist, id: "d-2", full_name: "Phạm Quốc Dũng", is_active: false },
      { ...cardiologist, id: "d-3", full_name: "Lê Minh Châu", has_account: false },
    ]);
    mocked.fetchStaff.mockResolvedValue([
      {
        id: "u-admin",
        email: "admin@example.test",
        full_name: "Quản trị",
        role: "admin",
        is_active: true,
        doctor_id: null,
      },
      {
        id: "u-an",
        email: "an@example.test",
        full_name: "Nguyễn Văn An",
        role: "doctor",
        is_active: true,
        doctor_id: "d-1",
      },
      {
        id: "u-dung",
        email: "dung@example.test",
        full_name: "Phạm Quốc Dũng",
        role: "doctor",
        is_active: false,
        doctor_id: "d-2",
      },
    ]);
    renderWithClient(<AdminPage account={admin} />);

    const roster = await panel("Bác sĩ và lịch làm việc");
    expect(await roster.findByText(/đăng nhập: an@example\.test/)).toBeVisible();
    expect(
      roster.getByText(/tài khoản dung@example\.test đã khoá · ngừng nhận lịch/),
    ).toBeVisible();
    expect(roster.getByText(/chưa có tài khoản/)).toBeVisible();
    // Administrators come from the shell; there is no staff account form any more.
    expect(screen.queryByRole("region", { name: "Tài khoản nhân viên" })).toBeNull();
    expect(screen.queryByText("Lễ tân")).toBeNull();
  });

  it("adds a specialty with a code made from its name", async () => {
    mocked.createSpecialty.mockResolvedValue({
      id: "s-3",
      code: "tai-mui-hong",
      name: "Tai Mũi Họng",
      description: "Viêm xoang",
      is_active: true,
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const specialties = await panel("Chuyên khoa");
    expect(await specialties.findByText("nhi-khoa · đang ẩn")).toBeVisible();
    await user.type(specialties.getByLabelText("Tên chuyên khoa"), "Tai Mũi Họng");
    expect(specialties.getByLabelText("Mã chuyên khoa")).toHaveValue("tai-mui-hong");
    await user.type(specialties.getByLabelText("Mô tả (không bắt buộc)"), "Viêm xoang");
    await user.click(specialties.getByRole("button", { name: "Thêm chuyên khoa" }));

    expect(await specialties.findByText("Đã thêm chuyên khoa Tai Mũi Họng.")).toBeVisible();
    expect(mocked.createSpecialty.mock.calls[0]?.[0]).toEqual({
      code: "tai-mui-hong",
      name: "Tai Mũi Họng",
      description: "Viêm xoang",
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
