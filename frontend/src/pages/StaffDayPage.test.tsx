import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import * as clinic from "../api/clinic";
import { cardiologist, doctorAccount, receptionAccount, staffVisit } from "../test/fixtures";
import { renderWithClient } from "../test/render";
import { StaffDayPage } from "./StaffDayPage";

vi.mock("../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchStaffVisits: vi.fn(),
  advanceVisit: vi.fn(),
}));

const mocked = vi.mocked(clinic);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchDoctors.mockResolvedValue([cardiologist]);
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
