import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import * as clinic from "../api/clinic";
import { cardiologist, doctorAccount, receptionAccount, staffVisit } from "../test/fixtures";
import { renderWithClient } from "../test/render";
import { StaffDayPage } from "./StaffDayPage";

vi.mock("../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchStaffVisits: vi.fn(),
  fetchVisitDays: vi.fn(),
  advanceVisit: vi.fn(),
}));

const mocked = vi.mocked(clinic);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchVisitDays.mockResolvedValue([]);
});

describe("StaffDayPage for reception", () => {
  it("checks a patient in and reports it", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([staffVisit()]);
    mocked.advanceVisit.mockResolvedValue(staffVisit({ status: "checked_in" }));
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={receptionAccount} />);

    const row = (await screen.findAllByRole("row"))[1];
    expect(row).toHaveTextContent("Trần Thị Lan");
    expect(row).toHaveTextContent("0912345678");
    expect(row).toHaveTextContent("ThS.BS Nguyễn Văn An");
    await user.click(within(row).getByRole("button", { name: /^Check-in/ }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Đã ghi nhận đến khám: Trần Thị Lan lúc 09:20",
    );
    expect(mocked.advanceVisit).toHaveBeenCalledWith("v-1", "check-in");
  });

  it("shows why the API refused a step", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([staffVisit()]);
    mocked.advanceVisit.mockRejectedValue(
      new ApiError("Bệnh nhân vẫn có thể đến, chưa đánh dấu vắng được.", {
        status: 409,
        code: "no_show_too_early",
      }),
    );
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={receptionAccount} />);

    await user.click(await screen.findByRole("button", { name: /^Đánh dấu vắng/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("chưa đánh dấu vắng được");
    expect(mocked.advanceVisit).toHaveBeenCalledWith("v-1", "no-show");
  });

  it("filters the day by doctor", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([]);
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={receptionAccount} />);

    await screen.findByRole("option", { name: "ThS.BS Nguyễn Văn An — Tim mạch" });
    await user.selectOptions(screen.getByLabelText("Bác sĩ"), "ThS.BS Nguyễn Văn An — Tim mạch");

    expect(mocked.fetchStaffVisits).toHaveBeenLastCalledWith(expect.any(String), "d-1");
    expect(await screen.findByText("Không có lịch khám nào trong ngày này.")).toBeVisible();
  });
});

describe("StaffDayPage for a doctor", () => {
  it("checks in and marks no-shows on the doctor's own visits, with no reception", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([
      staffVisit({ status: "booked", reason: "Tái khám" }),
    ]);
    mocked.advanceVisit.mockResolvedValue(staffVisit({ status: "checked_in" }));
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={doctorAccount} />);

    const row = (await screen.findAllByRole("row"))[1];
    expect(within(row).getByRole("button", { name: /^Đánh dấu vắng/ })).toBeVisible();
    expect(within(row).queryByRole("button", { name: /^Check-in/ })).toBeNull();
    await user.click(within(row).getByRole("button", { name: /^Đã đến Trần Thị Lan/ }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Đã ghi nhận đến khám: Trần Thị Lan lúc 09:20",
    );
    expect(mocked.advanceVisit).toHaveBeenCalledWith("v-1", "check-in");
  });

  it("shows reasons, no phone and lets the doctor finish a checked-in visit", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([
      staffVisit({
        status: "checked_in",
        reason: "Đau ngực khi gắng sức",
        patient: {
          full_name: "Trần Thị Lan",
          date_of_birth: "1990-05-17",
          gender: "female",
          phone: null,
        },
      }),
      staffVisit({ id: "v-2", status: "booked", reason: "Tái khám" }),
    ]);
    mocked.advanceVisit.mockResolvedValue(staffVisit({ status: "completed" }));
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={doctorAccount} />);

    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(rows[0]).toHaveTextContent("Đau ngực khi gắng sức");
    expect(rows[0]).not.toHaveTextContent("0912345678");
    expect(within(rows[0]).queryByRole("button", { name: /^Đã đến/ })).toBeNull();
    expect(screen.queryByLabelText("Bác sĩ")).toBeNull();

    await user.click(within(rows[0]).getByRole("button", { name: /^Đã khám xong/ }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã ghi nhận khám xong");
    expect(mocked.advanceVisit).toHaveBeenCalledWith("v-1", "complete");
    expect(mocked.fetchStaffVisits).toHaveBeenCalledWith(expect.any(String), undefined);
  });
});

describe("StaffDayPage days with visits", () => {
  // Sunday 13 December 2026, 10:00 in Vietnam. Only Date is faked; timers stay real.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-13T03:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens a day ahead from its count, to look at without recording anything", async () => {
    mocked.fetchVisitDays.mockResolvedValue([
      { date: "2026-12-13", visits: 2 },
      { date: "2026-12-14", visits: 1 },
      { date: "2026-12-17", visits: 3 },
      { date: "2027-01-05", visits: 1 },
    ]);
    mocked.fetchStaffVisits.mockResolvedValue([staffVisit({ reason: "Tái khám" })]);
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={doctorAccount} />);

    const today = await screen.findByRole("button", { name: "Hôm nay: 2 lịch" });
    expect(today).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "T5 17/12: 3 lịch" })).toBeVisible();
    expect(screen.getByRole("button", { name: "T3 05/01/2027: 1 lịch" })).toBeVisible();
    expect(await screen.findByRole("button", { name: /^Đã đến/ })).toBeVisible();
    expect(screen.queryByText(/Ngày chưa tới/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Ngày mai: 1 lịch" }));

    expect(mocked.fetchStaffVisits).toHaveBeenLastCalledWith("2026-12-14", undefined);
    expect(screen.getByLabelText("Ngày")).toHaveValue("2026-12-14");
    expect(screen.getByRole("button", { name: "Ngày mai: 1 lịch" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(today).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/Ngày chưa tới: chỉ xem lịch/)).toBeVisible();
    const row = (await screen.findAllByRole("row"))[1];
    expect(row).toHaveTextContent("Tái khám");
    expect(within(row).queryByRole("button")).toBeNull();
    expect(mocked.fetchVisitDays).toHaveBeenCalledWith(undefined);
  });

  it("counts the chosen doctor's days and shows more on request", async () => {
    const days = Array.from({ length: 12 }, (_, index) => ({
      date: `2026-12-${String(14 + index).padStart(2, "0")}`,
      visits: index + 1,
    }));
    mocked.fetchVisitDays.mockImplementation((doctorId) =>
      Promise.resolve(doctorId === "d-1" ? days : []),
    );
    mocked.fetchStaffVisits.mockResolvedValue([]);
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={receptionAccount} />);

    expect(await screen.findByText("Chưa có lịch nào từ hôm nay trở đi.")).toBeVisible();
    await screen.findByRole("option", { name: "ThS.BS Nguyễn Văn An — Tim mạch" });
    await user.selectOptions(screen.getByLabelText("Bác sĩ"), "ThS.BS Nguyễn Văn An — Tim mạch");

    const strip = within(await screen.findByRole("list", { name: "Ngày có lịch" }));
    expect(await strip.findAllByRole("button", { name: /lịch$/ })).toHaveLength(10);
    await user.click(strip.getByRole("button", { name: "Xem thêm 2 ngày" }));
    expect(strip.getAllByRole("button", { name: /lịch$/ })).toHaveLength(12);
    expect(strip.getByRole("button", { name: "Thu gọn" })).toBeVisible();
    expect(mocked.fetchVisitDays).toHaveBeenLastCalledWith("d-1");
  });
});
