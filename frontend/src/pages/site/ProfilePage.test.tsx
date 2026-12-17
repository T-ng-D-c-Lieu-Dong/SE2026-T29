import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "../../api/auth";
import { ApiError } from "../../api/client";
import * as clinic from "../../api/clinic";
import { ME_QUERY_KEY } from "../../session";
import { patientAccount } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import type { Account } from "../../types";
import { ProfilePage } from "./ProfilePage";

vi.mock("../../api/auth", () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
}));
vi.mock("../../api/clinic", () => ({ fetchVersion: vi.fn() }));

const mockedAuth = vi.mocked(auth);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(clinic).fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abc1234" });
});

describe("ProfilePage", () => {
  it("shows the patient's details, and the sign-in email it cannot change", () => {
    renderWithClient(<ProfilePage account={patientAccount} />);

    expect(screen.getByLabelText("Email đăng nhập")).toHaveValue("lan@example.test");
    expect(screen.getByLabelText("Email đăng nhập")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Họ và tên")).toHaveValue("Trần Thị Lan");
    expect(screen.getByLabelText("Ngày sinh")).toHaveValue("1990-05-17");
    expect(screen.getByLabelText("Giới tính")).toHaveValue("female");
    expect(screen.getByLabelText("Số điện thoại")).toHaveValue("0912345678");
    // Nothing changed yet, nothing to save.
    expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Hồ sơ" })).toHaveAttribute("aria-current", "page");
  });

  it("sends only what changed, then shows the account as saved", async () => {
    const saved: Account = {
      ...patientAccount,
      full_name: "Trần Thị Mai",
      patient: { ...patientAccount.patient!, full_name: "Trần Thị Mai", gender: "other" },
    };
    mockedAuth.updateProfile.mockResolvedValue(saved);
    const user = userEvent.setup();
    const { queryClient } = renderWithClient(<ProfilePage account={patientAccount} />);
    // The app's header reads the account from the cache.
    const setQueryData = vi.spyOn(queryClient, "setQueryData");

    await user.clear(screen.getByLabelText("Họ và tên"));
    await user.type(screen.getByLabelText("Họ và tên"), "  Trần Thị Mai ");
    await user.selectOptions(screen.getByLabelText("Giới tính"), "other");
    // The same number written differently is no change.
    await user.clear(screen.getByLabelText("Số điện thoại"));
    await user.type(screen.getByLabelText("Số điện thoại"), "0912 345 678");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã lưu thông tin của bạn.");
    expect(mockedAuth.updateProfile.mock.calls[0]?.[0]).toEqual({
      full_name: "Trần Thị Mai",
      gender: "other",
    });
    expect(setQueryData).toHaveBeenCalledWith(ME_QUERY_KEY, saved);
  });

  it("shows why the server refused a change", async () => {
    mockedAuth.updateProfile.mockRejectedValue(
      new ApiError("Thông tin chưa hợp lệ: phone.", { status: 422 }),
    );
    const user = userEvent.setup();
    renderWithClient(<ProfilePage account={patientAccount} />);

    await user.clear(screen.getByLabelText("Số điện thoại"));
    await user.type(screen.getByLabelText("Số điện thoại"), "091 23");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Thông tin chưa hợp lệ: phone.");
    expect(mockedAuth.updateProfile.mock.calls[0]?.[0]).toEqual({ phone: "091 23" });
  });

  it("changes the password once the new one is typed the same twice", async () => {
    mockedAuth.changePassword.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithClient(<ProfilePage account={patientAccount} />);

    await user.type(screen.getByLabelText("Mật khẩu hiện tại"), "old-password-1");
    await user.type(screen.getByLabelText("Mật khẩu mới (ít nhất 8 ký tự)"), "new-password-2");
    await user.type(screen.getByLabelText("Nhập lại mật khẩu mới"), "new-password-3");
    await user.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("không khớp nhau");
    expect(mockedAuth.changePassword).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Nhập lại mật khẩu mới"));
    await user.type(screen.getByLabelText("Nhập lại mật khẩu mới"), "new-password-2");
    await user.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Đã đổi mật khẩu.");
    expect(mockedAuth.changePassword.mock.calls[0]?.[0]).toEqual({
      current_password: "old-password-1",
      new_password: "new-password-2",
    });
    expect(screen.getByLabelText("Mật khẩu hiện tại")).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says when the current password is wrong, and keeps what was typed", async () => {
    mockedAuth.changePassword.mockRejectedValue(
      new ApiError("Mật khẩu hiện tại không đúng.", { status: 400, code: "wrong_password" }),
    );
    const user = userEvent.setup();
    renderWithClient(<ProfilePage account={patientAccount} />);

    await user.type(screen.getByLabelText("Mật khẩu hiện tại"), "not-it-at-all");
    await user.type(screen.getByLabelText("Mật khẩu mới (ít nhất 8 ký tự)"), "new-password-2");
    await user.type(screen.getByLabelText("Nhập lại mật khẩu mới"), "new-password-2");
    await user.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Mật khẩu hiện tại không đúng.");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Đổi mật khẩu" })).toBeEnabled();
    });
    expect(screen.getByLabelText("Mật khẩu mới (ít nhất 8 ký tự)")).toHaveValue("new-password-2");
  });

  it("refuses a new password that is the current one", async () => {
    const user = userEvent.setup();
    renderWithClient(<ProfilePage account={patientAccount} />);

    for (const label of [
      "Mật khẩu hiện tại",
      "Mật khẩu mới (ít nhất 8 ký tự)",
      "Nhập lại mật khẩu mới",
    ]) {
      await user.type(screen.getByLabelText(label), "same-password-1");
    }
    await user.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("phải khác mật khẩu hiện tại");
    expect(mockedAuth.changePassword).not.toHaveBeenCalled();
  });
});
