import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../api/clinic";
import { ApiError } from "../api/client";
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
  removeDoctor: vi.fn(),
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

  it("only adds doctors, and lists each one with the email they sign in with", async () => {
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
    expect(roster.getAllByText("T2 07:30–11:30")).toHaveLength(3);
    // Administrators come from the shell and specialties with the database; specialties, hours
    // and time off change only through the admin API.
    expect(
      screen.getAllByRole("region").map((region) => region.getAttribute("aria-labelledby")),
    ).toEqual(["doctor-create-heading", "doctors-heading"]);
    expect(screen.queryByText("Lễ tân")).toBeNull();
  });
});

describe("AdminPage removing a doctor", () => {
  async function confirmRemoval(user: ReturnType<typeof userEvent.setup>) {
    const roster = await panel("Bác sĩ và lịch làm việc");
    await user.click(
      await roster.findByRole("button", { name: "Xoá bác sĩ ThS.BS Nguyễn Văn An" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Xoá bác sĩ ThS.BS Nguyễn Văn An?" });
    expect(dialog).toHaveTextContent("chưa từng có lịch khám sẽ bị xoá hẳn");
    expect(dialog).toHaveTextContent("Phòng khám huỷ");
    await user.click(within(dialog).getByRole("button", { name: "Xoá bác sĩ" }));
    return roster;
  }

  it("deletes a doctor who never had a visit, with their account, and reloads the list", async () => {
    mocked.removeDoctor.mockResolvedValue({
      id: "d-1",
      full_name: "Nguyễn Văn An",
      deleted: true,
      visits: 0,
      cancelled_visits: 0,
      account_email: "an@example.test",
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await confirmRemoval(user);

    expect(
      await roster.findByText("Đã xoá bác sĩ ThS.BS Nguyễn Văn An và tài khoản an@example.test."),
    ).toBeVisible();
    expect(mocked.removeDoctor).toHaveBeenCalledWith("d-1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocked.fetchAllDoctors).toHaveBeenCalledTimes(2);
    expect(mocked.fetchStaff).toHaveBeenCalledTimes(2);
  });

  it("says what happened to a doctor kept on record because they had visits", async () => {
    mocked.removeDoctor.mockResolvedValue({
      id: "d-1",
      full_name: "Nguyễn Văn An",
      deleted: false,
      visits: 5,
      cancelled_visits: 2,
      account_email: "an@example.test",
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await confirmRemoval(user);

    expect(
      await roster.findByText(
        "Bác sĩ ThS.BS Nguyễn Văn An đã có 5 lịch khám nên được giữ lại để lưu lịch sử: " +
          "đã ngừng nhận lịch, huỷ 2 lịch sắp tới, khoá tài khoản an@example.test.",
      ),
    ).toBeVisible();
  });

  it("removes nothing when the administrator says no", async () => {
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await panel("Bác sĩ và lịch làm việc");
    await user.click(
      await roster.findByRole("button", { name: "Xoá bác sĩ ThS.BS Nguyễn Văn An" }),
    );
    await user.click(await screen.findByRole("button", { name: "Không" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocked.removeDoctor).not.toHaveBeenCalled();
  });

  it("reloads the list when the doctor was already removed", async () => {
    mocked.removeDoctor.mockRejectedValue(
      new ApiError("Doctor was not found", { status: 404, detail: "Doctor was not found" }),
    );
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await confirmRemoval(user);

    expect(await roster.findByRole("alert")).toHaveTextContent(
      "Bác sĩ này không còn trong danh sách. Danh sách đã được tải lại.",
    );
    expect(mocked.fetchAllDoctors).toHaveBeenCalledTimes(2);
  });
});
