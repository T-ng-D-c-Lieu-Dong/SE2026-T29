import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as clinic from "../../api/clinic";
import { ApiError } from "../../api/client";
import { renderWithClient } from "../../test/render";
import type { Room } from "../../types";
import { RoomsSection } from "./RoomsSection";

vi.mock("../../api/clinic", () => ({
  fetchRooms: vi.fn(),
  fetchAdminSpecialties: vi.fn(),
  createRoom: vi.fn(),
  updateRoom: vi.fn(),
  deleteRoom: vi.fn(),
}));

const mocked = vi.mocked(clinic);
const busy: Room = {
  id: "r-1",
  code: "P.101",
  name: "Phòng Nội 1",
  floor: 1,
  specialty: { id: "s-1", name: "Tim mạch" },
  is_active: true,
  doctors: 2,
};
const empty: Room = {
  id: "r-2",
  code: "P.102",
  name: null,
  floor: 1,
  specialty: null,
  is_active: true,
  doctors: 0,
};

async function list() {
  return within(await screen.findByRole("region", { name: "Danh sách phòng" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchRooms.mockResolvedValue([busy, empty]);
  mocked.fetchAdminSpecialties.mockResolvedValue([
    { id: "s-1", code: "tim-mach", name: "Tim mạch", description: null, is_active: true },
  ]);
});

describe("RoomsSection", () => {
  it("adds a room", async () => {
    mocked.createRoom.mockResolvedValue({ ...empty, id: "r-3", code: "P.201", floor: 2 });
    const user = userEvent.setup();
    renderWithClient(<RoomsSection />);

    const form = within(await screen.findByRole("region", { name: "Thêm phòng" }));
    await form.findByRole("option", { name: "Tim mạch" });
    await user.type(form.getByLabelText("Mã phòng"), " P.201 ");
    await user.type(form.getByLabelText("Tầng (không bắt buộc)"), "2");
    await user.selectOptions(form.getByLabelText("Chuyên khoa (không bắt buộc)"), "Tim mạch");
    await user.click(form.getByRole("button", { name: "Thêm phòng" }));

    expect(await form.findByRole("status")).toHaveTextContent("Đã thêm phòng P.201.");
    expect(mocked.createRoom).toHaveBeenCalledWith({
      code: "P.201",
      name: null,
      floor: 2,
      specialty_id: "s-1",
    });
    expect(form.getByLabelText("Mã phòng")).toHaveValue("");
    expect(mocked.fetchRooms).toHaveBeenCalledTimes(2);
  });

  it("says why a code is refused", async () => {
    mocked.createRoom.mockRejectedValue(
      new ApiError("Mã phòng này đã có. Hãy chọn mã khác.", { status: 409 }),
    );
    const user = userEvent.setup();
    renderWithClient(<RoomsSection />);

    const form = within(await screen.findByRole("region", { name: "Thêm phòng" }));
    await user.type(form.getByLabelText("Mã phòng"), "P.101");
    await user.click(form.getByRole("button", { name: "Thêm phòng" }));

    expect(await form.findByRole("alert")).toHaveTextContent("Mã phòng này đã có.");
  });

  it("lists rooms with their doctors, and deletes only an empty one", async () => {
    mocked.deleteRoom.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithClient(<RoomsSection />);

    const rooms = await list();
    const [first, second] = await rooms.findAllByRole("listitem");
    expect(first).toHaveTextContent("P.101 · Phòng Nội 1 · Tầng 1");
    expect(first).toHaveTextContent("Tim mạch · 2 bác sĩ");
    expect(second).toHaveTextContent("Dùng chung · Chưa có bác sĩ");
    expect(rooms.queryByRole("button", { name: "Xoá phòng P.101" })).toBeNull();

    await user.click(rooms.getByRole("button", { name: "Xoá phòng P.102" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Xoá phòng P.102?" }));
    await user.click(dialog.getByRole("button", { name: "Xoá phòng" }));

    expect(await rooms.findByRole("status")).toHaveTextContent("Đã xoá phòng P.102.");
    expect(mocked.deleteRoom).toHaveBeenCalledWith("r-2");
  });

  it("closes and reopens a room", async () => {
    mocked.updateRoom.mockResolvedValue({ ...busy, is_active: false });
    const user = userEvent.setup();
    renderWithClient(<RoomsSection />);

    const rooms = await list();
    await user.click(await rooms.findByRole("button", { name: "Đóng phòng P.101" }));

    expect(await rooms.findByRole("status")).toHaveTextContent("Đã đóng phòng P.101.");
    expect(mocked.updateRoom).toHaveBeenCalledWith("r-1", { is_active: false });
  });

  it("edits a room, sending only what changed", async () => {
    mocked.updateRoom.mockResolvedValue({ ...busy, code: "P.111" });
    const user = userEvent.setup();
    renderWithClient(<RoomsSection />);

    const rooms = await list();
    await user.click(await rooms.findByRole("button", { name: "Sửa phòng P.101" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Sửa phòng P.101" }));
    expect(dialog.getByText(/các bác sĩ trong phòng cũng đổi theo/)).toBeVisible();
    await user.clear(dialog.getByLabelText("Mã phòng"));
    await user.type(dialog.getByLabelText("Mã phòng"), "P.111");
    await user.click(dialog.getByRole("button", { name: "Lưu" }));

    expect(await rooms.findByRole("status")).toHaveTextContent("Đã cập nhật phòng P.111.");
    expect(mocked.updateRoom).toHaveBeenCalledWith("r-1", { code: "P.111" });
  });
});
