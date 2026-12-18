import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import * as clinic from "../api/clinic";
import * as prescriptions from "../api/prescriptions";
import {
  cardiologist,
  doctorAccount,
  prescription,
  receptionAccount,
  staffVisit,
} from "../test/fixtures";
import { renderWithClient } from "../test/render";
import { StaffDayPage } from "./StaffDayPage";

vi.mock("../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchStaffVisits: vi.fn(),
  fetchVisitDays: vi.fn(),
  advanceVisit: vi.fn(),
  searchPatientsAtDesk: vi.fn(),
  bookWalkInVisit: vi.fn(),
}));

vi.mock("../api/prescriptions", () => ({
  fetchStaffMedicines: vi.fn(),
  fetchVisitPrescription: vi.fn(),
  savePrescription: vi.fn(),
}));

const mocked = vi.mocked(clinic);
const mockedPrescriptions = vi.mocked(prescriptions);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchDoctors.mockResolvedValue([cardiologist]);
  mocked.fetchVisitDays.mockResolvedValue([]);
  mockedPrescriptions.fetchStaffMedicines.mockResolvedValue([
    {
      id: "m-1",
      name: "Paracetamol",
      strength: "500 mg",
      unit: "viên",
      price: 1500,
      stock: 120,
    },
    { id: "m-3", name: "Oresol", strength: null, unit: "gói", price: 3000, stock: 0 },
  ]);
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
        status: "in_progress",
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

describe("StaffDayPage prescriptions", () => {
  it("lets the doctor prescribe for a finished visit, one line per medicine", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([
      staffVisit({ status: "completed" }),
      staffVisit({ id: "v-2", status: "checked_in" }),
    ]);
    mockedPrescriptions.savePrescription.mockResolvedValue(prescription());
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={doctorAccount} />);

    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(within(rows[1]).queryByRole("button", { name: /^Kê đơn/ })).toBeNull();
    await user.click(within(rows[0]).getByRole("button", { name: "Kê đơn cho Trần Thị Lan" }));

    const dialog = await screen.findByRole("dialog", { name: "Kê đơn cho Trần Thị Lan" });
    await user.type(within(dialog).getByLabelText("Chẩn đoán"), "Viêm họng cấp");
    await user.selectOptions(
      await within(dialog).findByRole("combobox", { name: /^Tên thuốc/ }),
      "m-1",
    );
    await user.type(within(dialog).getByLabelText("Số lượng"), "10");
    await user.type(within(dialog).getByLabelText("Số ngày"), "5");
    await user.type(within(dialog).getByLabelText("Cách dùng"), "Uống 1 viên sau ăn");
    await user.click(within(dialog).getByRole("button", { name: "Thêm thuốc" }));
    const second = within(dialog).getByRole("group", { name: "Thuốc 2" });
    // A medicine already on the prescription cannot go on a second line.
    expect(within(second).getByRole("option", { name: /^Paracetamol/ })).toBeDisabled();
    await user.selectOptions(within(second).getByRole("combobox", { name: /^Tên thuốc/ }), "m-3");
    await user.type(within(second).getByLabelText("Số lượng"), "2");
    await user.type(within(dialog).getByLabelText(/^Lời dặn/), "Tái khám sau 5 ngày");
    await user.click(within(dialog).getByRole("button", { name: "Lưu đơn thuốc" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Đã lưu đơn thuốc cho Trần Thị Lan.",
    );
    expect(mockedPrescriptions.savePrescription).toHaveBeenCalledWith("v-1", {
      diagnosis: "Viêm họng cấp",
      advice: "Tái khám sau 5 ngày",
      items: [
        { medicine_id: "m-1", quantity: 10, usage: "Uống 1 viên sau ăn", days: 5 },
        { medicine_id: "m-3", quantity: 2, usage: null, days: null },
      ],
    });
  });

  it("changes a prescription waiting for its medicines and shows the API's refusal", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([
      staffVisit({ status: "completed", prescription_status: "pending" }),
    ]);
    mockedPrescriptions.fetchVisitPrescription.mockResolvedValue(prescription());
    mockedPrescriptions.savePrescription.mockRejectedValue(
      new ApiError("Đơn thuốc đã phát nên không sửa hay phát lại được.", {
        status: 409,
        code: "prescription_dispensed",
      }),
    );
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={doctorAccount} />);

    await user.click(await screen.findByRole("button", { name: "Sửa đơn cho Trần Thị Lan" }));
    const dialog = await screen.findByRole("dialog", { name: "Sửa đơn thuốc của Trần Thị Lan" });
    expect(within(dialog).getByLabelText("Chẩn đoán")).toHaveValue("Viêm họng cấp");
    expect(within(dialog).getByLabelText("Số lượng")).toHaveValue(10);
    await user.click(within(dialog).getByRole("button", { name: "Lưu đơn thuốc" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Đơn thuốc đã phát");
  });

  it("only shows a prescription the pharmacy handed out", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([
      staffVisit({ status: "completed", prescription_status: "dispensed" }),
    ]);
    mockedPrescriptions.fetchVisitPrescription.mockResolvedValue(
      prescription({ status: "dispensed", dispensed_at: "2026-12-14T03:00:00+00:00" }),
    );
    const user = userEvent.setup();
    renderWithClient(<StaffDayPage account={doctorAccount} />);

    await user.click(await screen.findByRole("button", { name: "Xem đơn cho Trần Thị Lan" }));
    const dialog = await screen.findByRole("dialog", { name: "Đơn thuốc của Trần Thị Lan" });
    expect(await within(dialog).findByText("Paracetamol 500 mg")).toBeVisible();
    expect(dialog).toHaveTextContent("Đã phát thuốc");
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(mockedPrescriptions.fetchStaffMedicines).not.toHaveBeenCalled();
  });

  it("gives reception no prescription button", async () => {
    mocked.fetchStaffVisits.mockResolvedValue([staffVisit({ status: "completed" })]);
    renderWithClient(<StaffDayPage account={receptionAccount} />);

    await screen.findAllByRole("row");
    expect(screen.queryByRole("button", { name: /^Kê đơn/ })).toBeNull();
  });
});
