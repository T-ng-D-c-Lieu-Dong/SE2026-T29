import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../api/clinic";
import { ApiError } from "../api/client";
import { cardiologist } from "../test/fixtures";
import { renderWithClient } from "../test/render";
import type { Account, Doctor, Specialty } from "../types";
import { AdminPage } from "./AdminPage";
import { sectionFromHash } from "./admin/sections";

vi.mock("../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchAllDoctors: vi.fn(),
  fetchAdminSpecialties: vi.fn(),
  fetchStaff: vi.fn(),
  createDoctor: vi.fn(),
  removeDoctor: vi.fn(),
  updateDoctor: vi.fn(),
  fetchAdminVisits: vi.fn(),
  cancelVisitForClinic: vi.fn(),
  saveWorkingHours: vi.fn(),
  fetchTimeOff: vi.fn(),
  addTimeOff: vi.fn(),
  removeTimeOff: vi.fn(),
  fetchAdminPatients: vi.fn(),
  fetchAdminPatient: vi.fn(),
  lockPatient: vi.fn(),
  unlockPatient: vi.fn(),
  fetchRooms: vi.fn(),
  createRoom: vi.fn(),
  updateRoom: vi.fn(),
  deleteRoom: vi.fn(),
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
  window.location.hash = "";
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchAllDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchAdminSpecialties.mockResolvedValue([heart, hiddenChildren]);
  mocked.fetchStaff.mockResolvedValue([]);
  mocked.fetchRooms.mockResolvedValue([
    {
      id: "r-1",
      code: "P.201",
      name: null,
      floor: 2,
      specialty: null,
      is_active: false,
      doctors: 1,
    },
    {
      id: "r-2",
      code: "P.202",
      name: "Phòng Tim 2",
      floor: 2,
      specialty: { id: "s-1", name: "Tim mạch" },
      is_active: true,
      doctors: 0,
    },
    {
      id: "r-9",
      code: "P.999",
      name: null,
      floor: null,
      specialty: null,
      is_active: false,
      doctors: 0,
    },
  ]);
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
    // A closed room is not offered to a new doctor.
    expect(form.queryByRole("option", { name: /P\.999/ })).toBeNull();
    await user.selectOptions(
      form.getByLabelText("Phòng khám (không bắt buộc)"),
      "P.202 · Phòng Tim 2 · Tầng 2",
    );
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
      room_id: "r-2",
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

describe("AdminPage sidebar", () => {
  it("lists the sections and opens doctors by default", async () => {
    renderWithClient(<AdminPage account={admin} />);

    const nav = screen.getByRole("navigation", { name: "Mục quản trị" });
    const doctors = within(nav).getByRole("link", { name: "Bác sĩ" });
    expect(doctors).toHaveAttribute("href", "#/bac-si");
    expect(doctors).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("main", { name: "Bác sĩ" })).toBeVisible();
    expect(await screen.findByRole("region", { name: "Thêm bác sĩ" })).toBeVisible();
  });

  it("reads the open section from the URL hash", () => {
    expect(sectionFromHash("#/bac-si")).toBe("bac-si");
    expect(sectionFromHash("")).toBe("bac-si");
    expect(sectionFromHash("#/khong-co")).toBe("bac-si");
  });
});

describe("AdminPage finding and editing a doctor", () => {
  const children: Doctor = {
    ...cardiologist,
    id: "d-2",
    full_name: "Lê Thu Hà",
    title: "BS",
    room: "P.205",
    specialty: { id: "s-2", name: "Nhi khoa" },
  };

  it("finds doctors by name without Vietnamese marks, and by specialty", async () => {
    mocked.fetchAllDoctors.mockResolvedValue([cardiologist, children]);
    mocked.fetchAdminSpecialties.mockResolvedValue([heart, { ...hiddenChildren, is_active: true }]);
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await panel("Bác sĩ và lịch làm việc");
    await roster.findByText(/Lê Thu Hà/);
    await user.type(roster.getByRole("searchbox", { name: "Tìm bác sĩ" }), "thu ha");
    expect(roster.getAllByRole("listitem")).toHaveLength(1);
    expect(roster.getByText("1 trên 2 bác sĩ")).toBeVisible();
    await user.clear(roster.getByRole("searchbox", { name: "Tìm bác sĩ" }));
    await user.selectOptions(
      roster.getByRole("combobox", { name: "Lọc theo chuyên khoa" }),
      "Tim mạch",
    );
    expect(roster.getAllByRole("listitem")).toHaveLength(1);
    expect(roster.getByText(/Nguyễn Văn An/)).toBeVisible();
    await user.type(roster.getByRole("searchbox", { name: "Tìm bác sĩ" }), "không ai");
    expect(roster.getByText("Không có bác sĩ nào khớp.")).toBeVisible();
  });

  it("saves only what changed", async () => {
    mocked.updateDoctor.mockResolvedValue({
      ...cardiologist,
      room: "P.202",
      room_id: "r-2",
      slot_minutes: 30,
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await panel("Bác sĩ và lịch làm việc");
    await user.click(
      await roster.findByRole("button", { name: "Sửa bác sĩ ThS.BS Nguyễn Văn An" }),
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Sửa bác sĩ ThS.BS Nguyễn Văn An" }),
    );
    expect(dialog.getByLabelText("Họ và tên")).toHaveValue("Nguyễn Văn An");
    // The doctor's own room stays a choice even once closed.
    expect(dialog.getByLabelText("Phòng khám")).toHaveValue("r-1");
    expect(dialog.getByRole("option", { name: "P.201 · Tầng 2 (đã đóng)" })).toBeInTheDocument();
    await user.selectOptions(dialog.getByLabelText("Phòng khám"), "P.202 · Phòng Tim 2 · Tầng 2");
    await user.clear(dialog.getByLabelText("Số phút mỗi lượt khám"));
    await user.type(dialog.getByLabelText("Số phút mỗi lượt khám"), "30");
    await user.click(dialog.getByRole("button", { name: "Lưu" }));

    expect(await roster.findByRole("status")).toHaveTextContent(
      "Đã cập nhật bác sĩ ThS.BS Nguyễn Văn An.",
    );
    expect(mocked.updateDoctor).toHaveBeenCalledWith("d-1", { room_id: "r-2", slot_minutes: 30 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocked.fetchAllDoctors).toHaveBeenCalledTimes(2);
  });

  it("keeps the dialog open with the reason when saving fails", async () => {
    mocked.updateDoctor.mockRejectedValue(
      new ApiError("Request failed", { status: 422, detail: "invalid" }),
    );
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await panel("Bác sĩ và lịch làm việc");
    await user.click(
      await roster.findByRole("button", { name: "Sửa bác sĩ ThS.BS Nguyễn Văn An" }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Họ và tên"), " Văn");
    await user.click(dialog.getByRole("button", { name: "Lưu" }));

    expect(await dialog.findByRole("alert")).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("AdminPage removing a doctor", () => {
  async function confirmRemoval(user: ReturnType<typeof userEvent.setup>) {
    const roster = await panel("Bác sĩ và lịch làm việc");
    await user.click(
      await roster.findByRole("button", { name: "Xoá bác sĩ ThS.BS Nguyễn Văn An" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Xoá bác sĩ ThS.BS Nguyễn Văn An?" });
    expect(dialog).toHaveTextContent(
      "Bác sĩ và tài khoản đăng nhập sẽ bị xoá. Các lịch khám sắp tới của bác sĩ sẽ bị huỷ.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Xoá bác sĩ" }));
    return roster;
  }

  it("removes a doctor in one step, says so briefly and reloads the list", async () => {
    mocked.removeDoctor.mockResolvedValue({
      id: "d-1",
      full_name: "Nguyễn Văn An",
      cancelled_visits: 0,
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await confirmRemoval(user);

    expect(await roster.findByRole("status")).toHaveTextContent(
      /^Đã xoá bác sĩ ThS\.BS Nguyễn Văn An\.$/,
    );
    expect(mocked.removeDoctor).toHaveBeenCalledWith("d-1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocked.fetchAllDoctors).toHaveBeenCalledTimes(2);
    expect(mocked.fetchStaff).toHaveBeenCalledTimes(2);
  });

  it("says how many upcoming visits the removal cancelled", async () => {
    mocked.removeDoctor.mockResolvedValue({
      id: "d-1",
      full_name: "Nguyễn Văn An",
      cancelled_visits: 2,
    });
    const user = userEvent.setup();
    renderWithClient(<AdminPage account={admin} />);

    const roster = await confirmRemoval(user);

    expect(await roster.findByRole("status")).toHaveTextContent(
      "Đã xoá bác sĩ ThS.BS Nguyễn Văn An. Đã huỷ 2 lịch khám sắp tới.",
    );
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
