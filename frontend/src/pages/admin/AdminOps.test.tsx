import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../../api/clinic";
import type { Account } from "../../types";
import { renderWithClient } from "../../test/render";
import { DashboardSection } from "./DashboardSection";
import { StaffSection } from "./StaffSection";

vi.mock("../../api/clinic", () => ({
  fetchAdminDashboard: vi.fn(),
  fetchStaff: vi.fn(),
  createStaffAccount: vi.fn(),
  setStaffActive: vi.fn(),
}));

const mocked = vi.mocked(clinic);
const adminAccount: Account = {
  id: "u-admin",
  email: "admin@clinic.local",
  full_name: "Quản trị",
  role: "admin",
  patient: null,
  doctor: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Admin DashboardSection and StaffSection", () => {
  it("renders dashboard KPIs, live room table, and low stock warnings", async () => {
    mocked.fetchAdminDashboard.mockResolvedValue({
      today_total: 12,
      today_booked: 4,
      today_checked_in: 3,
      today_in_progress: 1,
      today_completed: 4,
      today_no_show: 0,
      today_cancelled: 0,
      last_30_days_total: 120,
      last_30_days_completed: 100,
      last_30_days_no_show: 10,
      last_30_days_cancelled: 10,
      pending_prescriptions_count: 2,
      today_pharmacy_revenue: 450000,
      last_30_days_pharmacy_revenue: 9200000,
      active_doctors_count: 5,
      active_rooms_count: 5,
      total_patients_count: 88,
      low_stock_medicines: [
        {
          id: "m-1",
          name: "Paracetamol",
          strength: "500mg",
          unit: "viên",
          stock: 5,
          low_stock_at: 20,
        },
      ],
      live_doctors: [
        {
          doctor_id: "d-1",
          full_name: "Nguyễn Văn An",
          title: "ThS.BS",
          specialty_id: "s-1",
          specialty_name: "Nội tổng quát",
          room: "P.101",
          slot_minutes: 30,
          is_working_today: true,
          current_queue_number: 2,
          waiting_count: 3,
          estimated_wait_minutes: 105,
          available_slots_today: 4,
          total_slots_today: 10,
        },
      ],
    });
    renderWithClient(<DashboardSection />);

    expect(await screen.findByText("Tổng quan hôm nay")).toBeVisible();
    expect(screen.getByText("STT #2")).toBeVisible();
    expect(screen.getByText("Paracetamol 500mg")).toBeVisible();
  });

  it("creates a receptionist account and locks an existing staff account", async () => {
    mocked.fetchStaff.mockResolvedValue([
      {
        id: "u-admin",
        email: "admin@clinic.local",
        full_name: "Quản trị",
        role: "admin",
        is_active: true,
        doctor_id: null,
      },
      {
        id: "u-rec",
        email: "letan@clinic.local",
        full_name: "Lê Thị Mai",
        role: "receptionist",
        is_active: true,
        doctor_id: null,
      },
    ]);
    mocked.createStaffAccount.mockResolvedValue({
      id: "u-rec-2",
      email: "moi@clinic.local",
      full_name: "Nhân viên Mới",
      role: "receptionist",
      is_active: true,
      doctor_id: null,
    });
    mocked.setStaffActive.mockResolvedValue({
      id: "u-rec",
      email: "letan@clinic.local",
      full_name: "Lê Thị Mai",
      role: "receptionist",
      is_active: false,
      doctor_id: null,
    });
    const user = userEvent.setup();
    renderWithClient(<StaffSection currentAccount={adminAccount} />);

    await user.type(await screen.findByLabelText("Họ và tên"), "Nhân viên Mới");
    await user.type(screen.getByLabelText("Email đăng nhập"), "moi@clinic.local");
    await user.type(screen.getByLabelText(/Mật khẩu/), "password123");
    await user.click(screen.getByRole("button", { name: "Tạo tài khoản nhân sự" }));

    expect(mocked.createStaffAccount.mock.calls[0]?.[0]).toEqual({
      full_name: "Nhân viên Mới",
      email: "moi@clinic.local",
      password: "password123",
      role: "receptionist",
    });
    expect(await screen.findByRole("status")).toHaveTextContent("moi@clinic.local");

    await user.click(screen.getByRole("button", { name: "Khoá tài khoản" }));
    expect(mocked.setStaffActive).toHaveBeenCalledWith("u-rec", false);
  });
});
