import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import * as clinic from "../../api/clinic";
import { CLINIC_INFO } from "../../clinicInfo";
import { cardiologist, patientAccount } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { HomePage } from "./HomePage";

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchSpecialties: vi.fn(),
  fetchDoctors: vi.fn(),
  listVisits: vi.fn(),
}));

const mocked = vi.mocked(clinic);

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mocked.listVisits.mockResolvedValue({ items: [], total: 0, limit: 1, offset: 0 });
  mocked.fetchSpecialties.mockResolvedValue([
    { id: "s-1", code: "tim-mach", name: "Tim mạch", description: null, is_active: true },
    { id: "s-2", code: "nhi-khoa", name: "Nhi khoa", description: null, is_active: true },
  ]);
  mocked.fetchDoctors.mockResolvedValue([
    cardiologist,
    { ...cardiologist, id: "d-2", title: null, full_name: "Lê Thu Hà", room: null },
  ]);
});

describe("HomePage", () => {
  it("shows the clinic's address, hotline and hours, its specialties and its doctors", async () => {
    renderWithClient(<HomePage />);

    const info = screen.getByRole("list", { name: "Thông tin phòng khám" });
    expect(info).toHaveTextContent(CLINIC_INFO.address);
    expect(within(info).getByRole("link", { name: CLINIC_INFO.hotline })).toHaveAttribute(
      "href",
      expect.stringMatching(/^tel:\d+$/),
    );
    for (const entry of CLINIC_INFO.openingHours) {
      expect(info).toHaveTextContent(`${entry.days}: ${entry.hours}`);
    }

    const specialties = await screen.findByRole("list", { name: "Chuyên khoa" });
    expect(
      within(specialties)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Tim mạch", "Nhi khoa"]);
    const doctors = await screen.findByRole("list", { name: "Đội ngũ bác sĩ" });
    const [first, second] = within(doctors).getAllByRole("listitem");
    expect(first).toHaveTextContent("ThS.BS Nguyễn Văn An");
    expect(first).toHaveTextContent("Tim mạch");
    expect(first).toHaveTextContent("P.201 · 20 phút mỗi lượt");
    expect(second).toHaveTextContent("Lê Thu Hà");
    expect(second).not.toHaveTextContent("P.201");
    expect(mocked.fetchDoctors).toHaveBeenCalledWith();
  });

  it("leads a visitor to booking and to signing in", () => {
    renderWithClient(<HomePage />);

    for (const link of screen.getAllByRole("link", { name: /Đặt lịch khám/ })) {
      expect(link).toHaveAttribute("href", "#/dat-lich");
    }
    expect(screen.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "#/dang-nhap");
    const nav = screen.getByRole("navigation", { name: "Trang" });
    expect(within(nav).getByRole("link", { name: "Trang chủ" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).queryByRole("link", { name: "Lịch của tôi" })).toBeNull();
  });

  it("gives a signed-in patient their visits in the menu instead of signing in", () => {
    renderWithClient(<HomePage account={patientAccount} />);

    const nav = screen.getByRole("navigation", { name: "Trang" });
    expect(within(nav).getByRole("link", { name: "Lịch của tôi" })).toHaveAttribute(
      "href",
      "#/lich-cua-toi",
    );
    expect(screen.queryByRole("link", { name: "Đăng nhập" })).toBeNull();
    expect(screen.getByTestId("account")).toHaveTextContent(patientAccount.full_name);
  });

  it("offers to retry when the doctors cannot be loaded", async () => {
    mocked.fetchDoctors.mockRejectedValueOnce(
      new ApiError("Máy chủ đang bận.", { status: 503, code: "unavailable" }),
    );
    const user = userEvent.setup();
    renderWithClient(<HomePage />);

    await user.click(await screen.findByRole("button", { name: /Thử lại/ }));

    expect(await screen.findByRole("list", { name: "Đội ngũ bác sĩ" })).toBeVisible();
    expect(mocked.fetchDoctors).toHaveBeenCalledTimes(2);
  });
});
