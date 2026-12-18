import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "./api/auth";
import { UnauthorizedError } from "./api/client";
import * as clinic from "./api/clinic";
import { Shell } from "./App";
import { CLINIC_INFO } from "./clinicInfo";
import { doctorAccount, patientAccount, receptionAccount } from "./test/fixtures";
import { renderWithClient } from "./test/render";

vi.mock("./api/auth", () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  updateMe: vi.fn(),
  changePassword: vi.fn(),
}));
vi.mock("./api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchSpecialties: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchDoctorSlots: vi.fn(),
  fetchDoctorAvailableDays: vi.fn(),
  listVisits: vi.fn(),
  bookVisit: vi.fn(),
  updateVisit: vi.fn(),
  cancelVisit: vi.fn(),
  searchPatientsAtDesk: vi.fn(),
  bookWalkInVisit: vi.fn(),
  fetchStaffVisits: vi.fn(),
  fetchVisitDays: vi.fn(),
  advanceVisit: vi.fn(),
  fetchAdminSpecialties: vi.fn(),
  fetchAllDoctors: vi.fn(),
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
  fetchStaff: vi.fn(),
}));

const mockedAuth = vi.mocked(auth);
const mockedClinic = vi.mocked(clinic);

beforeEach(() => {
  vi.clearAllMocks();
  mockedClinic.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mockedClinic.fetchSpecialties.mockResolvedValue([]);
  mockedClinic.listVisits.mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
  mockedClinic.fetchStaffVisits.mockResolvedValue([]);
  mockedClinic.fetchVisitDays.mockResolvedValue([]);
  mockedClinic.fetchDoctors.mockResolvedValue([]);
  mockedClinic.fetchDoctorAvailableDays.mockResolvedValue([]);
});

describe("Shell", () => {
  it("shows a visitor the home page, then signs in from its link to the patient's visits", async () => {
    mockedAuth.fetchMe.mockResolvedValue(null);
    mockedAuth.login.mockResolvedValue(patientAccount);
    const user = userEvent.setup();
    renderWithClient(<Shell />);

    expect(
      await screen.findByRole("heading", { level: 1, name: CLINIC_INFO.headline }),
    ).toBeVisible();
    expect(screen.queryByLabelText("Email")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Đăng nhập" }));

    await user.type(await screen.findByLabelText("Email"), " lan@example.test ");
    await user.type(screen.getByLabelText("Mật khẩu"), "correct-horse-1");
    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

    expect(await screen.findByRole("heading", { name: "Xin chào, Trần Thị Lan" })).toBeVisible();
    expect(window.location.hash).toBe("#/lich-cua-toi");
    expect(mockedAuth.login.mock.calls[0]?.[0]).toEqual({
      email: "lan@example.test",
      password: "correct-horse-1",
    });
    expect(screen.getByTestId("account")).toHaveTextContent("Bệnh nhân");
    expect(screen.getByRole("link", { name: "Lịch của tôi" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("lets a visitor browse booking slots, then asks to sign in when opening my visits", async () => {
    window.location.hash = "#/dat-lich";
    mockedAuth.fetchMe.mockResolvedValue(null);
    mockedAuth.login.mockResolvedValue(patientAccount);
    const user = userEvent.setup();
    renderWithClient(<Shell />);

    expect(await screen.findByRole("heading", { level: 1, name: "Đặt lịch khám" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Đăng nhập để đặt lịch" })).toBeVisible();

    window.location.hash = "#/lich-cua-toi";
    expect(await screen.findByText(/xem lịch khám của bạn/)).toBeVisible();
    await user.type(screen.getByLabelText("Email"), "lan@example.test");
    await user.type(screen.getByLabelText("Mật khẩu"), "correct-horse-1");
    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

    expect(await screen.findByRole("heading", { name: "Xin chào, Trần Thị Lan" })).toBeVisible();
    expect(window.location.hash).toBe("#/lich-cua-toi");
  });

  it("sends staff who sign in on the site to their own page", async () => {
    window.location.hash = "#/dang-nhap";
    mockedAuth.fetchMe.mockResolvedValue(null);
    mockedAuth.login.mockResolvedValue(receptionAccount);
    const user = userEvent.setup();
    renderWithClient(<Shell />);

    await user.type(await screen.findByLabelText("Email"), "mai@example.test");
    await user.type(screen.getByLabelText("Mật khẩu"), "correct-horse-1");
    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Lịch khám trong ngày" }),
    ).toBeVisible();
    expect(window.location.hash).toBe("#/");
  });

  it("shows the release and commit in the footer but not the deployment environment", async () => {
    mockedClinic.fetchVersion.mockResolvedValue({
      release: "main-29cd954",
      commit_sha: "29cd954326595",
      environment: "dev",
    });
    mockedAuth.fetchMe.mockResolvedValue(null);
    renderWithClient(<Shell />);

    const footer = await screen.findByTestId("version-footer");
    await waitFor(() => {
      expect(footer).toHaveTextContent("Release main-29cd954");
    });
    expect(footer).toHaveTextContent("Commit 29cd954");
    expect(screen.queryByText(/Môi trường/)).toBeNull();
  });

  it("keeps the visitor on the form when the password is wrong", async () => {
    window.location.hash = "#/dang-nhap";
    mockedAuth.fetchMe.mockResolvedValue(null);
    mockedAuth.login.mockRejectedValue(new UnauthorizedError("Email hoặc mật khẩu không đúng."));
    const user = userEvent.setup();
    renderWithClient(<Shell />);

    await user.type(await screen.findByLabelText("Email"), "lan@example.test");
    await user.type(screen.getByLabelText("Mật khẩu"), "wrong");
    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Email hoặc mật khẩu không đúng.");
    expect(screen.getByRole("heading", { name: "Đăng nhập hoặc tạo tài khoản" })).toBeVisible();
  });

  it("registers a patient with the details of the form", async () => {
    window.location.hash = "#/dang-nhap";
    mockedAuth.fetchMe.mockResolvedValue(null);
    mockedAuth.register.mockResolvedValue(patientAccount);
    const user = userEvent.setup();
    renderWithClient(<Shell />);

    await user.click(await screen.findByRole("tab", { name: "Đăng ký" }));
    await user.type(screen.getByLabelText("Họ và tên"), "Trần Thị Lan");
    await user.type(screen.getByLabelText("Ngày sinh"), "1990-05-17");
    await user.selectOptions(screen.getByLabelText("Giới tính"), "Nữ");
    await user.type(screen.getByLabelText("Số điện thoại"), "0912345678");
    await user.type(screen.getByLabelText("Email"), "lan@example.test");
    await user.type(screen.getByLabelText("Mật khẩu (ít nhất 8 ký tự)"), "correct-horse-1");
    await user.click(screen.getByRole("button", { name: "Tạo tài khoản" }));

    expect(await screen.findByRole("heading", { name: "Xin chào, Trần Thị Lan" })).toBeVisible();
    expect(mockedAuth.register.mock.calls[0]?.[0]).toEqual({
      full_name: "Trần Thị Lan",
      date_of_birth: "1990-05-17",
      gender: "female",
      phone: "0912345678",
      email: "lan@example.test",
      password: "correct-horse-1",
    });
  });

  it.each([
    [receptionAccount, "Lịch khám trong ngày"],
    [doctorAccount, "Phòng khám bác sĩ"],
  ])("sends staff to the day list of their role", async (account, heading) => {
    mockedAuth.fetchMe.mockResolvedValue(account);
    renderWithClient(<Shell />);

    expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeVisible();
  });

  it("goes back to the sign-in form when the session ends during use", async () => {
    window.location.hash = "#/lich-cua-toi";
    mockedAuth.fetchMe.mockResolvedValue(patientAccount);
    mockedClinic.listVisits.mockRejectedValue(new UnauthorizedError("Bạn cần đăng nhập."));
    renderWithClient(<Shell />);

    expect(await screen.findByRole("tab", { name: "Đăng nhập" })).toBeVisible();
  });

  it("signs out to the home page and clears the account's data", async () => {
    window.location.hash = "#/lich-cua-toi";
    mockedAuth.fetchMe.mockResolvedValue(patientAccount);
    mockedAuth.logout.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithClient(<Shell />);

    await user.click(await screen.findByRole("button", { name: "Đăng xuất" }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Đăng nhập" })).toBeVisible();
    });
    expect(window.location.hash).toBe("#/");
    expect(screen.queryByTestId("account")).toBeNull();
    expect(mockedAuth.logout).toHaveBeenCalledTimes(1);
  });
});
