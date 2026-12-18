import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../../api/clinic";
import { ApiError } from "../../api/client";
import { cardiologist, staffVisit } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { addDays, todayInBookingZone } from "../../time";
import { VisitsSection } from "./VisitsSection";

vi.mock("../../api/clinic", () => ({
  fetchAllDoctors: vi.fn(),
  fetchAdminVisits: vi.fn(),
  cancelVisitForClinic: vi.fn(),
  saveWorkingHours: vi.fn(),
  fetchTimeOff: vi.fn(),
  addTimeOff: vi.fn(),
  removeTimeOff: vi.fn(),
}));

const mocked = vi.mocked(clinic);

function page(items: ReturnType<typeof staffVisit>[], total = items.length) {
  return { items, total, limit: 20, offset: 0 };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchAllDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchAdminVisits.mockResolvedValue(page([staffVisit()]));
  mocked.fetchTimeOff.mockResolvedValue([]);
});

describe("VisitsSection visits", () => {
  it("lists the next seven days' visits and filters them", async () => {
    const user = userEvent.setup();
    renderWithClient(<VisitsSection />);

    const list = within(await screen.findByRole("region", { name: "Lịch khám" }));
    expect(await list.findByText("Trần Thị Lan")).toBeVisible();
    expect(list.getByText("0912345678")).toBeVisible();
    expect(list.getByText("1 lịch khám")).toBeVisible();
    const today = todayInBookingZone();
    expect(mocked.fetchAdminVisits).toHaveBeenLastCalledWith(
      expect.objectContaining({ dateFrom: today, dateTo: addDays(today, 6), offset: 0 }),
    );

    await user.selectOptions(list.getByLabelText("Trạng thái"), "Đã khám");
    await user.selectOptions(list.getByLabelText("Bác sĩ"), "ThS.BS Nguyễn Văn An");
    await user.type(list.getByLabelText("Tìm bệnh nhân"), "lan");
    await waitFor(() => {
      expect(mocked.fetchAdminVisits).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "completed", doctorId: "d-1", search: "lan" }),
      );
    });
  });

  it("cancels a booked visit for the clinic with a reason", async () => {
    mocked.cancelVisitForClinic.mockResolvedValue(
      staffVisit({ status: "cancelled", cancelled_by: "clinic", cancel_reason: "Hội chẩn" }),
    );
    const user = userEvent.setup();
    renderWithClient(<VisitsSection />);

    const list = within(await screen.findByRole("region", { name: "Lịch khám" }));
    await user.click(
      await list.findByRole("button", { name: "Huỷ lịch của Trần Thị Lan lúc 14/12/2026 09:20" }),
    );
    const dialog = within(await screen.findByRole("dialog", { name: "Huỷ lịch khám này?" }));
    expect(dialog.getByText(/sẽ bị huỷ/)).toHaveTextContent("ThS.BS Nguyễn Văn An");
    await user.type(dialog.getByLabelText(/Lý do/), "  Hội chẩn ");
    await user.click(dialog.getByRole("button", { name: "Huỷ lịch" }));

    expect(await list.findByRole("status")).toHaveTextContent(
      "Đã huỷ lịch của Trần Thị Lan lúc 14/12/2026 09:20.",
    );
    expect(mocked.cancelVisitForClinic).toHaveBeenCalledWith("v-1", "Hội chẩn");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocked.fetchAdminVisits).toHaveBeenCalledTimes(2);
  });

  it("keeps the dialog open with the reason when the visit can no longer be cancelled", async () => {
    mocked.cancelVisitForClinic.mockRejectedValue(
      new ApiError("Trạng thái lịch đã thay đổi. Hãy tải lại danh sách.", { status: 409 }),
    );
    const user = userEvent.setup();
    renderWithClient(<VisitsSection />);

    const list = within(await screen.findByRole("region", { name: "Lịch khám" }));
    await user.click(await list.findByRole("button", { name: /Huỷ lịch của Trần Thị Lan/ }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "Huỷ lịch" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent("Trạng thái lịch đã thay đổi");
    expect(mocked.cancelVisitForClinic).toHaveBeenCalledWith("v-1", null);
    await user.click(dialog.getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers cancelling only on a booked visit", async () => {
    mocked.fetchAdminVisits.mockResolvedValue(page([staffVisit({ status: "completed" })]));
    renderWithClient(<VisitsSection />);

    const list = within(await screen.findByRole("region", { name: "Lịch khám" }));
    expect(await list.findByText("Đã khám")).toBeVisible();
    expect(list.queryByRole("button", { name: /Huỷ lịch/ })).toBeNull();
  });
});

describe("VisitsSection cancelled visits", () => {
  it("shows who cancelled, when and why, newest first from the server", async () => {
    mocked.fetchAdminVisits.mockResolvedValue(
      page([
        staffVisit({
          status: "cancelled",
          cancelled_by: "clinic",
          cancelled_at: "2026-12-13T08:00:00+07:00",
          cancel_reason: "Bác sĩ đi hội chẩn",
        }),
        staffVisit({ id: "v-2", status: "cancelled", cancelled_by: "patient" }),
      ]),
    );
    const user = userEvent.setup();
    renderWithClient(<VisitsSection />);

    await user.click(await screen.findByRole("tab", { name: "Lịch đã huỷ" }));

    const list = within(await screen.findByRole("region", { name: "Lịch đã huỷ" }));
    const rows = await list.findAllByRole("row");
    expect(rows[1]).toHaveTextContent("Phòng khám");
    expect(rows[1]).toHaveTextContent("13/12/2026 08:00");
    expect(rows[1]).toHaveTextContent("Bác sĩ đi hội chẩn");
    expect(rows[2]).toHaveTextContent("Bệnh nhân");
    expect(rows[2]).toHaveTextContent("Không ghi");
    expect(mocked.fetchAdminVisits).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "cancelled", dateFrom: undefined, dateTo: undefined }),
    );
  });
});

describe("VisitsSection working hours and time off", () => {
  async function openSchedule(user: ReturnType<typeof userEvent.setup>) {
    renderWithClient(<VisitsSection />);
    await user.click(await screen.findByRole("tab", { name: "Giờ làm và ngày nghỉ" }));
  }

  it("adds a block to a day and saves the week", async () => {
    mocked.saveWorkingHours.mockResolvedValue(cardiologist);
    const user = userEvent.setup();
    await openSchedule(user);

    const hours = within(await screen.findByRole("region", { name: "Giờ làm trong tuần" }));
    expect(hours.getByLabelText("T2 ca 1 bắt đầu")).toHaveValue("07:30");
    await user.click(hours.getByRole("button", { name: "Thêm ca T2" }));
    await user.click(hours.getByRole("button", { name: "Thêm ca T7" }));
    await user.click(hours.getByRole("button", { name: "Lưu giờ làm" }));

    expect(await hours.findByRole("status")).toHaveTextContent(
      "Đã lưu giờ làm của ThS.BS Nguyễn Văn An.",
    );
    expect(mocked.saveWorkingHours).toHaveBeenCalledWith("d-1", [
      { weekday: 0, start: "07:30", end: "11:30" },
      { weekday: 0, start: "13:30", end: "16:30" },
      { weekday: 5, start: "07:30", end: "11:30" },
    ]);
  });

  it("shows the end of the day as 00:00 and saves it as 24:00", async () => {
    mocked.fetchAllDoctors.mockResolvedValue([
      { ...cardiologist, working_hours: [{ weekday: 6, start: "00:00", end: "24:00" }] },
    ]);
    mocked.saveWorkingHours.mockResolvedValue(cardiologist);
    const user = userEvent.setup();
    await openSchedule(user);

    const hours = within(await screen.findByRole("region", { name: "Giờ làm trong tuần" }));
    expect(hours.getByLabelText("CN ca 1 kết thúc")).toHaveValue("00:00");
    await user.click(hours.getByRole("button", { name: "Lưu giờ làm" }));

    await hours.findByRole("status");
    expect(mocked.saveWorkingHours).toHaveBeenCalledWith("d-1", [
      { weekday: 6, start: "00:00", end: "24:00" },
    ]);
  });

  it("adds time off in clinic time and says how many visits it cancelled", async () => {
    mocked.addTimeOff.mockResolvedValue({
      id: "t-1",
      doctor_id: "d-1",
      starts_at: "2026-12-20T07:00:00+07:00",
      ends_at: "2026-12-20T17:00:00+07:00",
      reason: "Nghỉ phép",
      cancelled_visits: 2,
    });
    const user = userEvent.setup();
    await openSchedule(user);

    const timeOff = within(await screen.findByRole("region", { name: "Ngày nghỉ" }));
    expect(await timeOff.findByText("Không có ngày nghỉ sắp tới.")).toBeVisible();
    await user.type(timeOff.getByLabelText("Nghỉ từ"), "2026-12-20T07:00");
    await user.type(timeOff.getByLabelText("Đến"), "2026-12-20T17:00");
    await user.type(timeOff.getByLabelText("Lý do (không bắt buộc)"), "Nghỉ phép");
    await user.click(timeOff.getByRole("button", { name: "Thêm ngày nghỉ" }));

    expect(await timeOff.findByRole("status")).toHaveTextContent(
      "Đã thêm ngày nghỉ. 2 lịch khám bị huỷ.",
    );
    expect(mocked.addTimeOff).toHaveBeenCalledWith("d-1", {
      starts_at: "2026-12-20T07:00:00+07:00",
      ends_at: "2026-12-20T17:00:00+07:00",
      reason: "Nghỉ phép",
    });
    expect(mocked.fetchTimeOff).toHaveBeenCalledTimes(2);
  });

  it("removes time off", async () => {
    mocked.fetchTimeOff.mockResolvedValue([
      {
        id: "t-1",
        doctor_id: "d-1",
        starts_at: "2026-12-20T07:00:00+07:00",
        ends_at: "2026-12-20T17:00:00+07:00",
        reason: null,
      },
    ]);
    mocked.removeTimeOff.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await openSchedule(user);

    const timeOff = within(await screen.findByRole("region", { name: "Ngày nghỉ" }));
    await user.click(
      await timeOff.findByRole("button", {
        name: "Xoá ngày nghỉ 20/12/2026 07:00 – 20/12/2026 17:00",
      }),
    );

    expect(await timeOff.findByRole("status")).toHaveTextContent("Đã xoá ngày nghỉ.");
    expect(mocked.removeTimeOff).toHaveBeenCalledWith("t-1");
  });
});
