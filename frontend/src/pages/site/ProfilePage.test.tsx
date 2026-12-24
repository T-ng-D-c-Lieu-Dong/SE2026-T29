import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "../../api/auth";
import * as clinic from "../../api/clinic";
import { doctorAccount, receptionAccount } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import { ProfilePage } from "./ProfilePage";

vi.mock("../../api/auth", () => ({
  updateMe: vi.fn(),
  changePassword: vi.fn(),
  logout: vi.fn(),
}));

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
}));

vi.mock("../../api/live", () => ({
  fetchNotifications: vi.fn().mockResolvedValue({ items: [], unread_count: 0 }),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

const mockedAuth = vi.mocked(auth);
const mockedClinic = vi.mocked(clinic);

beforeEach(() => {
  vi.clearAllMocks();
  mockedClinic.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
});

describe("ProfilePage for staff", () => {
  it("renders doctor specialty and allows changing password", async () => {
    mockedAuth.changePassword.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithClient(<ProfilePage account={doctorAccount} />);

    expect(screen.getByText("Tim mạch")).toBeVisible();
    await user.type(screen.getByLabelText("Mật khẩu hiện tại"), "old-pass-1");
    await user.type(screen.getByLabelText("Mật khẩu mới"), "new-pass-2");
    await user.type(screen.getByLabelText("Nhập lại mật khẩu mới"), "new-pass-2");
    await user.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã đổi mật khẩu thành công.");
    expect(mockedAuth.changePassword.mock.calls[0]?.[0]).toEqual({
      current_password: "old-pass-1",
      new_password: "new-pass-2",
    });
  });

  it("renders receptionist profile without patient-only fields", () => {
    renderWithClient(<ProfilePage account={receptionAccount} />);
    expect(screen.getByLabelText("Họ và tên")).toHaveValue(receptionAccount.full_name);
    expect(screen.queryByLabelText("Số điện thoại")).toBeNull();
  });
});
