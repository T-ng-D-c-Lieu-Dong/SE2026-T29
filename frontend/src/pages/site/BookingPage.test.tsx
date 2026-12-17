import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ConflictError } from "../../api/client";
import * as clinic from "../../api/clinic";
import { readHold, saveHold } from "../../bookingHold";
import { bookedVisit, patientAccount } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { addDays, todayInBookingZone } from "../../time";
import type { DoctorDay } from "../../types";
import { BookingPage } from "./BookingPage";

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchSpecialties: vi.fn(),
  fetchAvailabilityDays: vi.fn(),
  fetchAvailability: vi.fn(),
  bookVisit: vi.fn(),
}));

const mocked = vi.mocked(clinic);

const today = todayInBookingZone();
const tomorrow = addDays(today, 1);
const later = addDays(today, 2);

function at(date: string, time: string): string {
  return `${date}T${time}:00+07:00`;
}

const SLOT = at(tomorrow, "09:20");

const cardiologist: DoctorDay = {
  doctor: {
    id: "d-1",
    full_name: "Nguyễn Văn An",
    title: "ThS.BS",
    specialty_id: "s-1",
    specialty_name: "Tim mạch",
    slot_minutes: 20,
  },
  room: { code: "P.201", name: "Phòng tim mạch", floor: 2 },
  slots: [
    { starts_at: SLOT, ends_at: at(tomorrow, "09:40") },
    { starts_at: at(tomorrow, "14:00"), ends_at: at(tomorrow, "14:20") },
  ],
};

const fullyBooked: DoctorDay = {
  doctor: {
    id: "d-2",
    full_name: "Lê Thu Hà",
    title: null,
    specialty_id: "s-2",
    specialty_name: "Nhi khoa",
    slot_minutes: 30,
  },
  room: null,
  slots: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  window.location.hash = "#/dat-lich";
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.fetchSpecialties.mockResolvedValue([
    { id: "s-1", code: "tim-mach", name: "Tim mạch", description: null, is_active: true },
    { id: "s-2", code: "nhi-khoa", name: "Nhi khoa", description: null, is_active: true },
  ]);
  mocked.fetchAvailabilityDays.mockResolvedValue([
    { date: today, free_slots: 0 },
    { date: tomorrow, free_slots: 2 },
    { date: later, free_slots: 5 },
  ]);
  mocked.fetchAvailability.mockResolvedValue([cardiologist, fullyBooked]);
});

function slotsOf(name: string): HTMLElement {
  return screen.getByRole("list", { name: `Giờ trống của ${name}` });
}

async function chooseSlot(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await screen.findByRole("list", { name: "Giờ trống của ThS.BS Nguyễn Văn An" });
  await user.click(within(slotsOf("ThS.BS Nguyễn Văn An")).getByRole("button", { name: "09:20" }));
}

describe("BookingPage", () => {
  it("opens on the first day with free slots and shows who works then, where", async () => {
    renderWithClient(<BookingPage account={patientAccount} />);

    const days = await screen.findByRole("list", { name: "Ngày khám" });
    const [todayChip, tomorrowChip] = within(days).getAllByRole("button");
    expect(todayChip).toBeDisabled();
    expect(todayChip).toHaveAccessibleName(/^Hôm nay \(.+\): kín lịch$/);
    expect(tomorrowChip).toHaveAttribute("aria-pressed", "true");
    expect(tomorrowChip).toHaveTextContent("2 giờ trống");

    const doctors = await screen.findByRole("list", { name: /^Bác sĩ làm việc ngày / });
    const [first, second] = within(doctors).getAllByRole("listitem", { name: /./ });
    expect(first).toHaveAccessibleName("ThS.BS Nguyễn Văn An");
    expect(first).toHaveTextContent("Tim mạch · 20 phút mỗi lượt");
    expect(first).toHaveTextContent("P.201 · Tầng 2");
    expect(first).toHaveTextContent("2 giờ trống · từ 09:20");
    // The only doctor free that day opens by itself, on the earliest time of day.
    expect(within(first).getByRole("button", { name: /^ThS\.BS Nguyễn Văn An/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(
      within(slotsOf("ThS.BS Nguyễn Văn An"))
        .getAllByRole("button")
        .map((slot) => slot.textContent),
    ).toEqual(["09:20"]);
    expect(second).toHaveTextContent("Chưa xếp phòng");
    expect(second).toHaveTextContent("Đã kín lịch");
    expect(within(second).getByRole("button")).toBeDisabled();
    expect(mocked.fetchAvailability).toHaveBeenCalledWith(tomorrow, undefined);
    // No typing a date or a time: only the slots offered can be chosen.
    expect(screen.queryByLabelText(/Ngày khám/, { selector: "input" })).toBeNull();
  });

  it("opens one doctor at a time, on one time of day at a time", async () => {
    const pediatrician: DoctorDay = {
      ...fullyBooked,
      slots: [
        { starts_at: at(tomorrow, "08:00"), ends_at: at(tomorrow, "08:30") },
        { starts_at: at(tomorrow, "18:30"), ends_at: at(tomorrow, "19:00") },
      ],
    };
    mocked.fetchAvailability.mockResolvedValue([cardiologist, pediatrician]);
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    // Two doctors free: none opens by itself, each row says how many and from when.
    const doctors = await screen.findByRole("list", { name: /^Bác sĩ làm việc ngày / });
    const [first, second] = within(doctors).getAllByRole("listitem", { name: /./ });
    expect(screen.queryByRole("list", { name: /^Giờ trống của / })).toBeNull();
    expect(second).toHaveTextContent("2 giờ trống · từ 08:00");

    await user.click(within(second).getByRole("button", { name: /^Lê Thu Hà/ }));
    expect(within(slotsOf("Lê Thu Hà")).getByRole("button", { name: "08:00" })).toBeVisible();
    await user.click(within(first).getByRole("button", { name: /^ThS\.BS Nguyễn Văn An/ }));
    expect(screen.queryByRole("list", { name: "Giờ trống của Lê Thu Hà" })).toBeNull();

    const periods = screen.getByRole("group", { name: "Buổi khám của ThS.BS Nguyễn Văn An" });
    expect(within(periods).getByRole("button", { name: /^Buổi sáng/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(periods).getByRole("button", { name: /^Buổi chiều/ }));
    await user.click(
      within(slotsOf("ThS.BS Nguyễn Văn An")).getByRole("button", { name: "14:00" }),
    );
    expect(screen.getByText(/ThS\.BS Nguyễn Văn An · Tim mạch · P\.201/)).toBeVisible();
    expect(
      within(slotsOf("ThS.BS Nguyễn Văn An")).queryByRole("button", { name: "09:20" }),
    ).toBeNull();

    // Open again, the doctor's slots show the chosen one's time of day.
    await user.click(within(first).getByRole("button", { name: /^ThS\.BS Nguyễn Văn An/ }));
    expect(screen.queryByRole("list", { name: /^Giờ trống của / })).toBeNull();
    await user.click(within(first).getByRole("button", { name: /^ThS\.BS Nguyễn Văn An/ }));
    expect(
      within(slotsOf("ThS.BS Nguyễn Văn An")).getByRole("button", { name: "14:00" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("loads the doctors of another day when it is picked", async () => {
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    const days = await screen.findByRole("list", { name: "Ngày khám" });
    await user.click(within(days).getAllByRole("button")[2]);

    await waitFor(() => {
      expect(mocked.fetchAvailability).toHaveBeenCalledWith(later, undefined);
    });
  });

  it("shows one specialty from the hash, and all of them again from its chip", async () => {
    window.location.hash = "#/dat-lich/s-1";
    const user = userEvent.setup();
    renderWithClient(<BookingPage />);

    const chips = await screen.findByRole("navigation", { name: "Chuyên khoa" });
    expect(within(chips).getByRole("link", { name: "Tim mạch" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await waitFor(() => {
      expect(mocked.fetchAvailabilityDays).toHaveBeenCalledWith("s-1");
    });
    // A day picked in one specialty does not carry over to the next one.
    const days = await screen.findByRole("list", { name: "Ngày khám" });
    await user.click(within(days).getAllByRole("button")[2]);
    await waitFor(() => {
      expect(mocked.fetchAvailability).toHaveBeenLastCalledWith(later, "s-1");
    });
    await user.click(within(chips).getByRole("link", { name: "Tất cả" }));
    await waitFor(() => {
      expect(mocked.fetchAvailability).toHaveBeenLastCalledWith(tomorrow, undefined);
    });

    await waitFor(() => {
      expect(mocked.fetchAvailabilityDays).toHaveBeenLastCalledWith(undefined);
    });
    expect(window.location.hash).toBe("#/dat-lich");
  });

  it("books the chosen slot with the reason, then shows the booking code", async () => {
    mocked.bookVisit.mockResolvedValue(bookedVisit);
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    await chooseSlot(user);
    expect(screen.getByText(/ThS\.BS Nguyễn Văn An · Tim mạch · P\.201/)).toBeVisible();
    await user.type(screen.getByLabelText("Lý do khám (không bắt buộc)"), "  Đau ngực  ");
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Mã lịch của bạn: K7Q2M9XA");
    expect(mocked.bookVisit.mock.calls[0]?.[0]).toEqual({
      doctor_id: "d-1",
      starts_at: SLOT,
      reason: "Đau ngực",
    });
    expect(screen.getByRole("link", { name: "Xem lịch của tôi" })).toHaveAttribute(
      "href",
      "#/lich-cua-toi",
    );
  });

  it("drops a slot someone else took and reloads the free slots", async () => {
    mocked.bookVisit.mockRejectedValue(new ConflictError());
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Giờ khám này vừa có người đặt");
    expect(screen.getByRole("button", { name: "Đặt lịch khám" })).toBeDisabled();
    await waitFor(() => {
      expect(mocked.fetchAvailability.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it("keeps the choice when a rule of the clinic refuses it", async () => {
    mocked.bookVisit.mockRejectedValue(
      new ApiError("Mỗi ngày bạn chỉ đặt được một lịch cho mỗi chuyên khoa.", {
        status: 409,
        code: "specialty_daily_limit",
      }),
    );
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    await chooseSlot(user);
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("một lịch cho mỗi chuyên khoa");
    expect(
      within(slotsOf("ThS.BS Nguyễn Văn An")).getByRole("button", { name: "09:20" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("lets a visitor choose a slot, then holds it while they sign in", async () => {
    window.location.hash = "#/dat-lich/s-1";
    const user = userEvent.setup();
    renderWithClient(<BookingPage />);

    await chooseSlot(user);
    await user.type(screen.getByLabelText("Lý do khám (không bắt buộc)"), "Đau ngực");
    await user.click(screen.getByRole("button", { name: "Đăng nhập để đặt lịch" }));

    expect(window.location.hash).toBe("#/dang-nhap");
    expect(readHold()).toEqual({
      doctorId: "d-1",
      startsAt: SLOT,
      date: tomorrow,
      reason: "Đau ngực",
      returnHash: "#/dat-lich/s-1",
    });
    expect(mocked.bookVisit).not.toHaveBeenCalled();
  });

  it("opens on the held slot once the visitor has signed in, and lets go of the hold", async () => {
    saveHold({
      doctorId: "d-1",
      startsAt: at(later, "09:20"),
      date: later,
      reason: "Đau ngực",
      returnHash: "#/dat-lich",
    });
    mocked.fetchAvailability.mockResolvedValue([
      { ...cardiologist, slots: [{ starts_at: at(later, "09:20") }] },
    ]);
    renderWithClient(<BookingPage account={patientAccount} />);

    const slot = await screen.findByRole("button", { name: "09:20" });
    expect(slot).toHaveAttribute("aria-pressed", "true");
    expect(mocked.fetchAvailability).toHaveBeenCalledWith(later, undefined);
    expect(screen.getByLabelText("Lý do khám (không bắt buộc)")).toHaveValue("Đau ngực");
    expect(screen.getByRole("button", { name: "Đặt lịch khám" })).toBeEnabled();
    expect(readHold()).toBeNull();
  });

  it("says so when the held slot was taken while signing in", async () => {
    saveHold({
      doctorId: "d-1",
      startsAt: at(tomorrow, "07:00"),
      date: tomorrow,
      reason: "",
      returnHash: "#/dat-lich",
    });
    renderWithClient(<BookingPage account={patientAccount} />);

    expect(await screen.findByText(/vừa có người đặt hoặc không còn nhận/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Đặt lịch khám" })).toBeDisabled();
  });

  it("says when no slot is free in the coming days", async () => {
    mocked.fetchAvailabilityDays.mockResolvedValue([
      { date: today, free_slots: 0 },
      { date: tomorrow, free_slots: 0 },
    ]);
    renderWithClient(<BookingPage />);

    expect(await screen.findByText("Chưa còn giờ trống trong 2 ngày tới.")).toBeVisible();
    expect(mocked.fetchAvailability).not.toHaveBeenCalled();
  });
});
