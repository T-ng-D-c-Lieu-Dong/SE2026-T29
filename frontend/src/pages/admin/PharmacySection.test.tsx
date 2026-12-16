import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import * as pharmacy from "../../api/pharmacy";
import { renderWithClient } from "../../test/render";
import type { Medicine } from "../../types";
import { PharmacySection } from "./PharmacySection";

vi.mock("../../api/pharmacy", () => ({
  fetchMedicines: vi.fn(),
  createMedicine: vi.fn(),
  updateMedicine: vi.fn(),
  importStock: vi.fn(),
  countStock: vi.fn(),
  fetchStockMovements: vi.fn(),
}));

const mocked = vi.mocked(pharmacy);
const paracetamol: Medicine = {
  id: "m-1",
  name: "Paracetamol",
  strength: "500 mg",
  unit: "viên",
  price: 1500,
  stock: 120,
  low_stock_at: 20,
  is_low: false,
  is_active: true,
};
const amoxicillin: Medicine = {
  ...paracetamol,
  id: "m-2",
  name: "Amoxicillin",
  strength: "250 mg",
  stock: 4,
  is_low: true,
};
const oresol: Medicine = {
  ...paracetamol,
  id: "m-3",
  name: "Oresol",
  strength: null,
  unit: "gói",
  stock: 0,
  is_low: true,
};

async function catalog() {
  return within(await screen.findByRole("region", { name: "Danh mục thuốc" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocked.fetchMedicines.mockResolvedValue([amoxicillin, oresol, paracetamol]);
  mocked.fetchStockMovements.mockResolvedValue({ items: [], total: 0 });
});

describe("PharmacySection", () => {
  it("warns about the medicines running low and marks them in the list", async () => {
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    expect(await screen.findByText(/2 thuốc sắp hết hoặc đã hết:/)).toBeInTheDocument();
    expect(
      screen.getByText(/Amoxicillin 250 mg \(còn 4 viên\), Oresol \(còn 0 gói\)/),
    ).toBeInTheDocument();
    const list = await catalog();
    const [, low, out, plenty] = list.getAllByRole("row");
    expect(low).toHaveTextContent("Sắp hết");
    expect(out).toHaveTextContent("Hết thuốc");
    expect(plenty).toHaveTextContent("1.500 đ");
    expect(plenty).not.toHaveTextContent("Sắp hết");

    await user.selectOptions(list.getByLabelText("Tình trạng"), "Sắp hết hoặc đã hết");
    expect(list.getAllByRole("row")).toHaveLength(3);
    await user.selectOptions(list.getByLabelText("Tình trạng"), "Tất cả");
    await user.type(list.getByLabelText("Tìm thuốc"), "para");
    expect(list.getAllByRole("row")).toHaveLength(2);
  });

  it("adds a medicine", async () => {
    mocked.createMedicine.mockResolvedValue({ ...paracetamol, id: "m-9", stock: 0 });
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    const form = within(await screen.findByRole("region", { name: "Thêm thuốc" }));
    await user.type(form.getByLabelText("Tên thuốc"), " Paracetamol ");
    await user.type(form.getByLabelText("Hàm lượng (không bắt buộc)"), "500 mg");
    await user.type(form.getByLabelText("Giá mỗi đơn vị (đ)"), "1500");
    await user.click(form.getByRole("button", { name: "Thêm thuốc" }));

    expect(await form.findByRole("status")).toHaveTextContent("Đã thêm thuốc Paracetamol 500 mg.");
    expect(mocked.createMedicine).toHaveBeenCalledWith({
      name: "Paracetamol",
      strength: "500 mg",
      unit: "viên",
      price: 1500,
      low_stock_at: 10,
    });
    expect(form.getByLabelText("Tên thuốc")).toHaveValue("");
  });

  it("picks the unit from a list, or types another after choosing Khác", async () => {
    mocked.createMedicine.mockResolvedValue({ ...oresol, id: "m-9", unit: "túi" });
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    const form = within(await screen.findByRole("region", { name: "Thêm thuốc" }));
    const unit = form.getByRole("combobox", { name: /^Đơn vị/ });
    expect(unit).toHaveValue("viên");
    expect(
      within(unit)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["viên", "vỉ", "hộp", "chai", "lọ", "ống", "gói", "tuýp", "Khác…"]);
    expect(form.queryByLabelText("Đơn vị khác")).toBeNull();

    await user.selectOptions(unit, "Khác…");
    await user.type(form.getByLabelText("Đơn vị khác"), " túi ");
    await user.type(form.getByLabelText("Tên thuốc"), "Oresol");
    await user.type(form.getByLabelText("Giá mỗi đơn vị (đ)"), "3000");
    await user.click(form.getByRole("button", { name: "Thêm thuốc" }));

    expect(await form.findByRole("status")).toHaveTextContent("Đã thêm thuốc Oresol.");
    expect(mocked.createMedicine).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Oresol", unit: "túi" }),
    );
    // The form starts over from "viên".
    expect(form.getByRole("combobox", { name: /^Đơn vị/ })).toHaveValue("viên");
    expect(form.queryByLabelText("Đơn vị khác")).toBeNull();
  });

  it("keeps a unit outside the list when editing a medicine", async () => {
    mocked.fetchMedicines.mockResolvedValue([{ ...oresol, unit: "túi" }]);
    mocked.updateMedicine.mockResolvedValue({ ...oresol, unit: "chai" });
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    const list = await catalog();
    await user.click(await list.findByRole("button", { name: "Sửa thuốc Oresol" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Sửa thuốc Oresol" }));
    expect(dialog.getByRole("combobox", { name: /^Đơn vị/ })).toHaveDisplayValue("Khác…");
    expect(dialog.getByLabelText("Đơn vị khác")).toHaveValue("túi");

    await user.selectOptions(dialog.getByRole("combobox", { name: /^Đơn vị/ }), "chai");
    expect(dialog.queryByLabelText("Đơn vị khác")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Lưu" }));

    expect(await list.findByRole("status")).toHaveTextContent("Đã cập nhật thuốc Oresol.");
    expect(mocked.updateMedicine).toHaveBeenCalledWith("m-3", { unit: "chai" });
  });

  it("says when the name and strength are taken", async () => {
    mocked.createMedicine.mockRejectedValue(
      new ApiError("Đã có thuốc cùng tên và hàm lượng này.", { status: 409 }),
    );
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    const form = within(await screen.findByRole("region", { name: "Thêm thuốc" }));
    await user.type(form.getByLabelText("Tên thuốc"), "Paracetamol");
    await user.type(form.getByLabelText("Giá mỗi đơn vị (đ)"), "1500");
    await user.click(form.getByRole("button", { name: "Thêm thuốc" }));

    expect(await form.findByRole("alert")).toHaveTextContent("Đã có thuốc cùng tên");
  });

  it("receives stock", async () => {
    mocked.importStock.mockResolvedValue({ ...amoxicillin, stock: 54, is_low: false });
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    const list = await catalog();
    await user.click(await list.findByRole("button", { name: "Nhập kho Amoxicillin 250 mg" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Nhập kho Amoxicillin 250 mg" }),
    );
    expect(dialog.getByText("Đang còn 4 viên.")).toBeVisible();
    await user.type(dialog.getByLabelText("Số lượng nhập (viên)"), "50");
    await user.type(dialog.getByLabelText("Ghi chú (không bắt buộc)"), "Phiếu 12");
    await user.click(dialog.getByRole("button", { name: "Nhập kho" }));

    expect(await list.findByRole("status")).toHaveTextContent(
      "Đã nhập 50 viên Amoxicillin 250 mg. Tồn kho: 54 viên.",
    );
    expect(mocked.importStock).toHaveBeenCalledWith("m-2", 50, "Phiếu 12");
    expect(mocked.fetchMedicines).toHaveBeenCalledTimes(2);
  });

  it("records a count with why it differs", async () => {
    mocked.countStock.mockResolvedValue({ ...paracetamol, stock: 118 });
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    const list = await catalog();
    await user.click(await list.findByRole("button", { name: "Kiểm kho Paracetamol 500 mg" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Kiểm kho Paracetamol 500 mg" }),
    );
    expect(dialog.getByLabelText("Tồn thực tế (viên)")).toHaveValue(120);
    await user.clear(dialog.getByLabelText("Tồn thực tế (viên)"));
    await user.type(dialog.getByLabelText("Tồn thực tế (viên)"), "118");
    await user.type(dialog.getByLabelText("Lý do chênh lệch"), "Vỡ 2 viên");
    await user.click(dialog.getByRole("button", { name: "Lưu kiểm kho" }));

    expect(await list.findByRole("status")).toHaveTextContent(
      "Đã kiểm kho Paracetamol 500 mg: còn 118 viên (−2).",
    );
    expect(mocked.countStock).toHaveBeenCalledWith("m-1", 118, "Vỡ 2 viên");
  });

  it("stops keeping a medicine, sending only that change", async () => {
    mocked.updateMedicine.mockResolvedValue({ ...oresol, is_active: false });
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    const list = await catalog();
    await user.click(await list.findByRole("button", { name: "Sửa thuốc Oresol" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Sửa thuốc Oresol" }));
    await user.click(dialog.getByLabelText(/Ngừng dùng thuốc này/));
    await user.click(dialog.getByRole("button", { name: "Lưu" }));

    expect(await list.findByRole("status")).toHaveTextContent("Đã cập nhật thuốc Oresol.");
    expect(mocked.updateMedicine).toHaveBeenCalledWith("m-3", { is_active: false });
  });

  it("lists the stock movements, filtered by medicine", async () => {
    mocked.fetchStockMovements.mockResolvedValue({
      total: 2,
      items: [
        {
          id: "s-2",
          medicine: { id: "m-1", name: "Paracetamol", strength: "500 mg", unit: "viên" },
          kind: "adjust",
          quantity: -2,
          stock_after: 118,
          note: "Vỡ 2 viên",
          actor_name: "Quản trị",
          created_at: "2026-12-15T03:00:00Z",
        },
        {
          id: "s-1",
          medicine: { id: "m-1", name: "Paracetamol", strength: "500 mg", unit: "viên" },
          kind: "import",
          quantity: 120,
          stock_after: 120,
          note: null,
          actor_name: null,
          created_at: "2026-12-14T03:00:00Z",
        },
      ],
    });
    const user = userEvent.setup();
    renderWithClient(<PharmacySection />);

    await user.click(await screen.findByRole("tab", { name: "Lịch sử nhập xuất" }));
    const history = within(await screen.findByRole("region", { name: "Lịch sử nhập xuất" }));
    const [, adjusted, imported] = await history.findAllByRole("row");
    expect(adjusted).toHaveTextContent("Kiểm kho");
    expect(adjusted).toHaveTextContent("−2 viên");
    expect(adjusted).toHaveTextContent("Vỡ 2 viên");
    expect(imported).toHaveTextContent("+120 viên");
    expect(imported).toHaveTextContent("—");

    await user.selectOptions(history.getByLabelText("Thuốc"), "Paracetamol 500 mg");
    expect(mocked.fetchStockMovements).toHaveBeenLastCalledWith({
      medicineId: "m-1",
      kind: "",
      limit: 20,
      offset: 0,
    });
  });
});
