import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../../api/clinic";
import * as doctorApi from "../../api/doctor";
import { cardiologist, doctorAccount, staffVisit } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { DoctorQueuePage } from "./DoctorQueuePage";
import { DoctorSchedulePage } from "./DoctorSchedulePage";
import { DoctorStatsPage } from "./DoctorStatsPage";

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchStaffVisits: vi.fn(),
  fetchVisitDays: vi.fn(),
  advanceVisit: vi.fn(),
}));

vi.mock("../../api/doctor", () => ({
  fetchDoctorSchedule: vi.fn(),
  createDoctorTimeOff: vi.fn(),
  deleteDoctorTimeOff: vi.fn(),
  fetchDoctorStats: vi.fn(),
}));

vi.mock("../../api/live", () => ({
  fetchNotifications: vi.fn().mockResolvedValue({ items: [], unread_count: 0 }),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

const mockedClinic = vi.mocked(clinic);
const mockedDoctor = vi.mocked(doctorApi);

beforeEach(() => {
  vi.clearAllMocks();
  mockedClinic.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mockedClinic.fetchVisitDays.mockResolvedValue([]);
});

describe("DoctorQueuePage, DoctorSchedulePage, DoctorStatsPage", () => {
  it("shows rich queue info and next patient CTA", async () => {
    mockedClinic.fetchStaffVisits.mockResolvedValue([
      staffVisit({
        id: "v-1",
        status: "checked_in",
        queue_number: 1,
        booking_source: "walk_in",
        checked_in_at: new Date(Date.now() - 10 * 60_000).toISOString(),
        prescription_status: "pending",
      }),
    ]);
    renderWithClient(<DoctorQueuePage account={doctorAccount} />);

    expect(await screen.findByRole("button", { name: "Gọi bệnh nhân tiếp theo" })).toBeVisible();
    expect(screen.getByText(/Tại quầy/)).toBeVisible();
    expect(screen.getByText(/Đơn thuốc: Chờ phát thuốc/)).toBeVisible();
  });

  it("displays weekly working hours and allows adding time off", async () => {
    mockedDoctor.fetchDoctorSchedule.mockResolvedValue({
      doctor: cardiologist,
      time_off: [],
    });
    mockedDoctor.createDoctorTimeOff.mockResolvedValue({
      id: "to-1",
      doctor_id: cardiologist.id,
      starts_at: "2026-12-25T08:00:00+07:00",
      ends_at: "2026-12-25T17:00:00+07:00",
      reason: "Hội thảo",
      cancelled_visits: 1,
    });
    const user = userEvent.setup();
    renderWithClient(<DoctorSchedulePage account={doctorAccount} />);

    expect(await screen.findByText("Lịch làm việc hàng tuần")).toBeVisible();
    await user.type(screen.getByLabelText(/Lý do nghỉ/), "Hội thảo");
    await user.click(screen.getByRole("button", { name: "Đăng ký lịch nghỉ" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/1 lịch hẹn trùng giờ/);
  });

  it("renders personal stats and switches period", async () => {
    mockedDoctor.fetchDoctorStats.mockResolvedValue({
      days: 30,
      total_visits: 42,
      completed: 38,
      no_show: 2,
      cancelled: 2,
      booked: 0,
      checked_in: 0,
      in_progress: 0,
      completion_rate: 95,
      no_show_rate: 5,
      today_total: 5,
      today_completed: 3,
      today_waiting: 2,
      daily: [{ date: "2026-12-24", total: 5, completed: 3, no_show: 0, cancelled: 0 }],
    });
    const user = userEvent.setup();
    renderWithClient(<DoctorStatsPage account={doctorAccount} />);

    expect(await screen.findByText("42")).toBeVisible();
    expect(screen.getByText("Tỷ lệ: 95%")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "7 ngày" }));
    expect(mockedDoctor.fetchDoctorStats).toHaveBeenCalledWith(7);
  });
});
