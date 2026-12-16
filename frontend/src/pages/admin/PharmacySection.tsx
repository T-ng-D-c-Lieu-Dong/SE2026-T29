import { useId, useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeError } from "../../api/client";
import {
  countStock,
  createMedicine,
  fetchMedicines,
  fetchStockMovements,
  importStock,
  updateMedicine,
} from "../../api/pharmacy";
import { ErrorBanner, StatusBanner, WarningBanner } from "../../components/Banners";
import { FormDialog } from "../../components/FormDialog";
import { ClipboardListIcon, InboxIcon, PillIcon } from "../../components/Icons";
import { Pagination } from "../../components/Pagination";
import { formatMoney, medicineLabel, searchKey } from "../../labels";
import { formatDateTime } from "../../time";
import type {
  Medicine,
  MedicineInput,
  MedicineUpdate,
  StockMovement,
  StockMovementKind,
} from "../../types";

const PAGE_SIZE = 20;

const TABS = [
  { id: "danh-muc", label: "Danh mục thuốc" },
  { id: "lich-su", label: "Lịch sử nhập xuất" },
] as const;

type PharmacyTab = (typeof TABS)[number]["id"];

const KIND_LABELS: Record<StockMovementKind, string> = {
  import: "Nhập kho",
  dispense: "Phát thuốc",
  adjust: "Kiểm kho",
};

/** The units the "Đơn vị" list offers; "Khác…" lets the user type any other. */
const UNIT_CHOICES: readonly string[] = ["viên", "vỉ", "hộp", "chai", "lọ", "ống", "gói", "tuýp"];
const OTHER_UNIT = "__other__";

/** The pharmacy: the medicines the clinic keeps, with a warning for those running low,
 * receiving and counting stock, and the history of every movement. */
export function PharmacySection(): ReactNode {
  const [tab, setTab] = useState<PharmacyTab>("danh-muc");
  const baseId = useId();
  const medicinesQuery = useQuery({ queryKey: ["admin-medicines"], queryFn: fetchMedicines });
  const medicines = medicinesQuery.data ?? [];

  return (
    <div className="admin-stack">
      <div className="tabs tabs--section" role="tablist" aria-label="Nhà thuốc">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            id={`${baseId}-${entry.id}-tab`}
            aria-controls={`${baseId}-${entry.id}-panel`}
            aria-selected={tab === entry.id}
            className="tabs__tab"
            onClick={() => {
              setTab(entry.id);
            }}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${baseId}-${tab}-panel`} aria-labelledby={`${baseId}-${tab}-tab`}>
        {tab === "danh-muc" ? (
          <CatalogTab medicines={medicines} isLoading={medicinesQuery.isPending} />
        ) : (
          <HistoryTab medicines={medicines} />
        )}
      </div>
    </div>
  );
}

/** Units of a medicine: "50 viên". */
function units(count: number, medicine: { unit: string }): string {
  return `${count.toLocaleString("vi-VN")} ${medicine.unit}`;
}

function LowStockWarning({ medicines }: { medicines: Medicine[] }): ReactNode {
  const low = medicines.filter((medicine) => medicine.is_active && medicine.is_low);
  if (low.length === 0) {
    return null;
  }
  const shown = low.slice(0, 5);
  return (
    <WarningBanner>
      <p className="banner__message">
        <strong>{low.length} thuốc sắp hết hoặc đã hết:</strong>{" "}
        {shown
          .map((medicine) => `${medicineLabel(medicine)} (còn ${units(medicine.stock, medicine)})`)
          .join(", ")}
        {low.length > shown.length ? ` và ${low.length - shown.length} thuốc khác` : ""}.
      </p>
    </WarningBanner>
  );
}

function CatalogTab({
  medicines,
  isLoading,
}: {
  medicines: Medicine[];
  isLoading: boolean;
}): ReactNode {
  return (
    <div className="admin-stack">
      <LowStockWarning medicines={medicines} />
      <div className="admin-columns">
        <MedicineCreatePanel />
        <MedicinesPanel medicines={medicines} isLoading={isLoading} />
      </div>
    </div>
  );
}

interface MedicineFields {
  name: string;
  strength: string;
  unit: string;
  price: string;
  lowStockAt: string;
  /** "Khác…" is chosen, so the unit is typed rather than picked. */
  customUnit: boolean;
}

function emptyFields(): MedicineFields {
  return {
    name: "",
    strength: "",
    unit: "viên",
    price: "",
    lowStockAt: "10",
    customUnit: false,
  };
}

function fieldsOf(medicine: Medicine): MedicineFields {
  return {
    name: medicine.name,
    strength: medicine.strength ?? "",
    unit: medicine.unit,
    price: String(medicine.price),
    lowStockAt: String(medicine.low_stock_at),
    customUnit: !UNIT_CHOICES.includes(medicine.unit),
  };
}

function inputOf(fields: MedicineFields): MedicineInput {
  const strength = fields.strength.trim();
  return {
    name: fields.name.trim(),
    strength: strength === "" ? null : strength,
    unit: fields.unit.trim(),
    price: Number(fields.price),
    low_stock_at: Number(fields.lowStockAt),
  };
}

/** The inputs of a medicine, shared by adding and editing one. */
function MedicineFieldset({
  fields,
  onChange,
}: {
  fields: MedicineFields;
  onChange: (fields: MedicineFields) => void;
}): ReactNode {
  return (
    <>
      <div className="field-row">
        <label className="field">
          <span>Tên thuốc</span>
          <input
            name="medicine_name"
            required
            maxLength={120}
            placeholder="Paracetamol"
            value={fields.name}
            onChange={(event) => {
              onChange({ ...fields, name: event.target.value });
            }}
          />
        </label>
        <label className="field">
          <span>Hàm lượng (không bắt buộc)</span>
          <input
            name="medicine_strength"
            maxLength={60}
            placeholder="500 mg"
            value={fields.strength}
            onChange={(event) => {
              onChange({ ...fields, strength: event.target.value });
            }}
          />
        </label>
      </div>
      <div className="field-row">
        <div className="unit-field">
          <label className="field">
            <span>Đơn vị</span>
            <select
              name="medicine_unit"
              value={fields.customUnit ? OTHER_UNIT : fields.unit}
              onChange={(event) => {
                const chosen = event.target.value;
                onChange(
                  chosen === OTHER_UNIT
                    ? { ...fields, unit: "", customUnit: true }
                    : { ...fields, unit: chosen, customUnit: false },
                );
              }}
            >
              {UNIT_CHOICES.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
              <option value={OTHER_UNIT}>Khác…</option>
            </select>
          </label>
          {fields.customUnit ? (
            <label className="field">
              <span>Đơn vị khác</span>
              <input
                name="medicine_unit_other"
                required
                maxLength={20}
                placeholder="túi, miếng, bút tiêm…"
                value={fields.unit}
                onChange={(event) => {
                  onChange({ ...fields, unit: event.target.value });
                }}
              />
            </label>
          ) : null}
        </div>
        <label className="field">
          <span>Giá mỗi đơn vị (đ)</span>
          <input
            type="number"
            name="medicine_price"
            required
            min={0}
            max={100_000_000}
            value={fields.price}
            onChange={(event) => {
              onChange({ ...fields, price: event.target.value });
            }}
          />
        </label>
      </div>
      <label className="field">
        <span>Báo sắp hết khi còn từ</span>
        <input
          type="number"
          name="medicine_low_stock_at"
          required
          min={0}
          max={1_000_000}
          value={fields.lowStockAt}
          onChange={(event) => {
            onChange({ ...fields, lowStockAt: event.target.value });
          }}
        />
      </label>
    </>
  );
}

function useRefreshPharmacy(): () => void {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-medicines"] });
    void queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
  };
}

function MedicineCreatePanel(): ReactNode {
  const refresh = useRefreshPharmacy();
  const [fields, setFields] = useState<MedicineFields>(emptyFields);
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (input: MedicineInput) => createMedicine(input),
    onSuccess: (medicine) => {
      setNotice(`Đã thêm thuốc ${medicineLabel(medicine)}. Nhập kho để có thuốc phát.`);
      setFields(emptyFields());
      refresh();
    },
    onError: () => {
      setNotice(null);
    },
  });

  return (
    <section className="panel" aria-labelledby="medicine-create-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <PillIcon />
          </span>
          <div>
            <h2 id="medicine-create-heading">Thêm thuốc</h2>
            <p className="panel__subtitle">Thuốc mới có tồn kho 0 cho tới khi nhập kho</p>
          </div>
        </div>
      </div>
      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(inputOf(fields));
        }}
      >
        <MedicineFieldset fields={fields} onChange={setFields} />
        {mutation.isError ? <ErrorBanner {...describeError(mutation.error)} /> : null}
        {notice ? <StatusBanner message={notice} /> : null}
        <button type="submit" className="button button--primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Đang thêm…" : "Thêm thuốc"}
        </button>
      </form>
    </section>
  );
}

type StockFilter = "" | "low" | "inactive";

function StockBadge({ medicine }: { medicine: Medicine }): ReactNode {
  if (!medicine.is_active) {
    return <span className="badge badge--inactive">Ngừng dùng</span>;
  }
  if (medicine.stock === 0) {
    return <span className="badge badge--out">Hết thuốc</span>;
  }
  if (medicine.is_low) {
    return <span className="badge badge--low">Sắp hết</span>;
  }
  return null;
}

type Action = { kind: "import" | "count" | "edit"; medicine: Medicine };

function MedicinesPanel({
  medicines,
  isLoading,
}: {
  medicines: Medicine[];
  isLoading: boolean;
}): ReactNode {
  const refresh = useRefreshPharmacy();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StockFilter>("");
  const [action, setAction] = useState<Action | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = useMemo(() => {
    const key = searchKey(query.trim());
    return medicines.filter((medicine) => {
      if (filter === "low" && !(medicine.is_active && medicine.is_low)) return false;
      if (filter === "inactive" && medicine.is_active) return false;
      return key === "" || searchKey(medicineLabel(medicine)).includes(key);
    });
  }, [medicines, query, filter]);

  function done(message: string): void {
    setAction(null);
    setNotice(message);
    refresh();
  }

  return (
    <section className="panel" aria-labelledby="medicines-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <ClipboardListIcon />
          </span>
          <div>
            <h2 id="medicines-heading">Danh mục thuốc</h2>
            <p className="panel__subtitle">
              {medicines.length} thuốc ·{" "}
              {medicines.filter((medicine) => medicine.is_active && medicine.is_low).length} sắp hết
            </p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <label className="field filter-bar__grow">
          <span>Tìm thuốc</span>
          <input
            type="search"
            placeholder="Tên thuốc hoặc hàm lượng"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Tình trạng</span>
          <select
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value as StockFilter);
            }}
          >
            <option value="">Tất cả</option>
            <option value="low">Sắp hết hoặc đã hết</option>
            <option value="inactive">Ngừng dùng</option>
          </select>
        </label>
      </div>

      {notice ? <StatusBanner message={notice} /> : null}

      {isLoading ? (
        <p className="loading" role="status">
          Đang tải danh mục thuốc…
        </p>
      ) : shown.length === 0 ? (
        <div className="empty">
          <span className="empty__icon" aria-hidden="true">
            <InboxIcon />
          </span>
          <p className="empty__title">
            {medicines.length === 0 ? "Chưa có thuốc nào." : "Không có thuốc nào khớp."}
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Danh mục thuốc</caption>
            <thead>
              <tr>
                <th scope="col">Thuốc</th>
                <th scope="col" className="num">
                  Giá
                </th>
                <th scope="col" className="num">
                  Tồn kho
                </th>
                <th scope="col">
                  <span className="sr-only">Thao tác</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((medicine) => {
                const label = medicineLabel(medicine);
                return (
                  <tr
                    key={medicine.id}
                    className={medicine.is_active ? undefined : "medicine-row--inactive"}
                  >
                    <td data-label="Thuốc">
                      <strong>{label}</strong>
                      <span className="cell-sub">Đơn vị: {medicine.unit}</span>
                    </td>
                    <td data-label="Giá" className="num">
                      {formatMoney(medicine.price)}
                    </td>
                    <td data-label="Tồn kho" className="num">
                      <span className="stock-cell">
                        <StockBadge medicine={medicine} />
                        {units(medicine.stock, medicine)}
                      </span>
                    </td>
                    <td className="table__actions">
                      <span className="row-actions">
                        <button
                          type="button"
                          className="button button--sm button--ghost"
                          aria-label={`Nhập kho ${label}`}
                          onClick={() => {
                            setNotice(null);
                            setAction({ kind: "import", medicine });
                          }}
                        >
                          Nhập kho
                        </button>
                        <button
                          type="button"
                          className="button button--sm button--ghost"
                          aria-label={`Kiểm kho ${label}`}
                          onClick={() => {
                            setNotice(null);
                            setAction({ kind: "count", medicine });
                          }}
                        >
                          Kiểm kho
                        </button>
                        <button
                          type="button"
                          className="button button--sm button--ghost"
                          aria-label={`Sửa thuốc ${label}`}
                          onClick={() => {
                            setNotice(null);
                            setAction({ kind: "edit", medicine });
                          }}
                        >
                          Sửa
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {action?.kind === "import" ? (
        <ImportDialog
          key={action.medicine.id}
          medicine={action.medicine}
          onDone={done}
          onCancel={() => {
            setAction(null);
          }}
        />
      ) : null}
      {action?.kind === "count" ? (
        <CountDialog
          key={action.medicine.id}
          medicine={action.medicine}
          onDone={done}
          onCancel={() => {
            setAction(null);
          }}
        />
      ) : null}
      {action?.kind === "edit" ? (
        <MedicineEditDialog
          key={action.medicine.id}
          medicine={action.medicine}
          onDone={done}
          onCancel={() => {
            setAction(null);
          }}
        />
      ) : null}
    </section>
  );
}

interface DialogProps {
  medicine: Medicine;
  onDone: (message: string) => void;
  onCancel: () => void;
}

function ImportDialog({ medicine, onDone, onCancel }: DialogProps): ReactNode {
  const label = medicineLabel(medicine);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const mutation = useMutation({
    mutationFn: () => importStock(medicine.id, Number(quantity), note.trim() || null),
    onSuccess: (updated) => {
      onDone(
        `Đã nhập ${units(Number(quantity), updated)} ${label}. Tồn kho: ${units(updated.stock, updated)}.`,
      );
    },
  });

  return (
    <FormDialog
      open
      title={`Nhập kho ${label}`}
      submitLabel="Nhập kho"
      pendingLabel="Đang nhập…"
      isPending={mutation.isPending}
      error={mutation.error ? describeError(mutation.error) : null}
      onCancel={onCancel}
      onSubmit={() => {
        mutation.mutate();
      }}
    >
      <p className="form-note">Đang còn {units(medicine.stock, medicine)}.</p>
      <label className="field">
        <span>Số lượng nhập ({medicine.unit})</span>
        <input
          type="number"
          required
          min={1}
          max={1_000_000}
          value={quantity}
          onChange={(event) => {
            setQuantity(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Ghi chú (không bắt buộc)</span>
        <input
          maxLength={200}
          placeholder="Số phiếu nhập, nhà cung cấp"
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </label>
    </FormDialog>
  );
}

function CountDialog({ medicine, onDone, onCancel }: DialogProps): ReactNode {
  const label = medicineLabel(medicine);
  const [stock, setStock] = useState(String(medicine.stock));
  const [note, setNote] = useState("");
  const mutation = useMutation({
    mutationFn: () => countStock(medicine.id, Number(stock), note),
    onSuccess: (updated) => {
      const difference = updated.stock - medicine.stock;
      onDone(
        difference === 0
          ? `Tồn kho ${label} không đổi: ${units(updated.stock, updated)}.`
          : `Đã kiểm kho ${label}: còn ${units(updated.stock, updated)} (${difference > 0 ? "+" : "−"}${Math.abs(difference)}).`,
      );
    },
  });

  return (
    <FormDialog
      open
      title={`Kiểm kho ${label}`}
      submitLabel="Lưu kiểm kho"
      pendingLabel="Đang lưu…"
      isPending={mutation.isPending}
      error={mutation.error ? describeError(mutation.error) : null}
      onCancel={onCancel}
      onSubmit={() => {
        mutation.mutate();
      }}
    >
      <p className="form-note">
        Sổ sách ghi còn {units(medicine.stock, medicine)}. Phần chênh lệch được ghi vào lịch sử kèm
        lý do.
      </p>
      <label className="field">
        <span>Tồn thực tế ({medicine.unit})</span>
        <input
          type="number"
          required
          min={0}
          max={1_000_000}
          value={stock}
          onChange={(event) => {
            setStock(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Lý do chênh lệch</span>
        <input
          required
          maxLength={200}
          placeholder="Vỡ, hết hạn, đếm lại"
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </label>
    </FormDialog>
  );
}

/** Only the fields that changed. */
function medicineChanges(medicine: Medicine, next: MedicineInput, isActive: boolean) {
  const changes: MedicineUpdate = {};
  if (next.name !== medicine.name) changes.name = next.name;
  if (next.strength !== medicine.strength) changes.strength = next.strength;
  if (next.unit !== medicine.unit) changes.unit = next.unit;
  if (next.price !== medicine.price) changes.price = next.price;
  if (next.low_stock_at !== medicine.low_stock_at) changes.low_stock_at = next.low_stock_at;
  if (isActive !== medicine.is_active) changes.is_active = isActive;
  return changes;
}

function MedicineEditDialog({ medicine, onDone, onCancel }: DialogProps): ReactNode {
  const [fields, setFields] = useState<MedicineFields>(() => fieldsOf(medicine));
  const [isActive, setIsActive] = useState(medicine.is_active);
  const mutation = useMutation({
    mutationFn: (changes: MedicineUpdate) => updateMedicine(medicine.id, changes),
    onSuccess: (updated) => {
      onDone(`Đã cập nhật thuốc ${medicineLabel(updated)}.`);
    },
  });

  return (
    <FormDialog
      open
      title={`Sửa thuốc ${medicineLabel(medicine)}`}
      submitLabel="Lưu"
      pendingLabel="Đang lưu…"
      isPending={mutation.isPending}
      error={mutation.error ? describeError(mutation.error) : null}
      onCancel={onCancel}
      onSubmit={() => {
        const changes = medicineChanges(medicine, inputOf(fields), isActive);
        if (Object.keys(changes).length === 0) {
          onCancel();
          return;
        }
        mutation.mutate(changes);
      }}
    >
      <MedicineFieldset fields={fields} onChange={setFields} />
      <label className="check-field">
        <input
          type="checkbox"
          checked={!isActive}
          onChange={(event) => {
            setIsActive(!event.target.checked);
          }}
        />
        Ngừng dùng thuốc này (bác sĩ không kê được nữa)
      </label>
    </FormDialog>
  );
}

function HistoryTab({ medicines }: { medicines: Medicine[] }): ReactNode {
  const [medicineId, setMedicineId] = useState("");
  const [kind, setKind] = useState<StockMovementKind | "">("");
  const [page, setPage] = useState(0);
  const movementsQuery = useQuery({
    queryKey: ["stock-movements", medicineId, kind, page],
    queryFn: () =>
      fetchStockMovements({ medicineId, kind, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="panel" aria-labelledby="stock-movements-heading">
      <div className="panel__header">
        <div className="panel__title">
          <div>
            <h2 id="stock-movements-heading">Lịch sử nhập xuất</h2>
            <p className="panel__subtitle">
              {movementsQuery.data ? `${movementsQuery.data.total} lần` : "Đang tải…"}
            </p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <label className="field filter-bar__grow">
          <span>Thuốc</span>
          <select
            value={medicineId}
            onChange={(event) => {
              setMedicineId(event.target.value);
              setPage(0);
            }}
          >
            <option value="">Mọi thuốc</option>
            {medicines.map((medicine) => (
              <option key={medicine.id} value={medicine.id}>
                {medicineLabel(medicine)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Loại</span>
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as StockMovementKind | "");
              setPage(0);
            }}
          >
            <option value="">Mọi loại</option>
            {(Object.keys(KIND_LABELS) as StockMovementKind[]).map((value) => (
              <option key={value} value={value}>
                {KIND_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {movementsQuery.isError ? (
        <ErrorBanner
          {...describeError(movementsQuery.error)}
          onRetry={() => {
            void movementsQuery.refetch();
          }}
        />
      ) : !movementsQuery.data ? (
        <p className="loading" role="status">
          Đang tải lịch sử…
        </p>
      ) : movementsQuery.data.items.length === 0 ? (
        <div className="empty">
          <span className="empty__icon" aria-hidden="true">
            <InboxIcon />
          </span>
          <p className="empty__title">Chưa có lần nhập xuất nào khớp.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Lịch sử nhập xuất</caption>
            <thead>
              <tr>
                <th scope="col">Thời gian</th>
                <th scope="col">Thuốc</th>
                <th scope="col">Loại</th>
                <th scope="col" className="num">
                  Số lượng
                </th>
                <th scope="col" className="num">
                  Tồn sau
                </th>
                <th scope="col">Người làm</th>
                <th scope="col">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {movementsQuery.data.items.map((movement) => (
                <MovementRow key={movement.id} movement={movement} />
              ))}
            </tbody>
          </table>
          <Pagination
            label="Phân trang lịch sử nhập xuất"
            page={page}
            pageSize={PAGE_SIZE}
            total={movementsQuery.data.total}
            unit="lần"
            onPageChange={setPage}
          />
        </div>
      )}
    </section>
  );
}

function MovementRow({ movement }: { movement: StockMovement }): ReactNode {
  const { medicine } = movement;
  const sign = movement.quantity > 0 ? "+" : "−";
  return (
    <tr>
      <td data-label="Thời gian">{formatDateTime(movement.created_at)}</td>
      <td data-label="Thuốc">{medicineLabel(medicine)}</td>
      <td data-label="Loại">{KIND_LABELS[movement.kind]}</td>
      <td
        data-label="Số lượng"
        className={`num ${movement.quantity > 0 ? "quantity--in" : "quantity--out"}`}
      >
        {sign}
        {units(Math.abs(movement.quantity), medicine)}
      </td>
      <td data-label="Tồn sau" className="num">
        {units(movement.stock_after, medicine)}
      </td>
      <td data-label="Người làm">{movement.actor_name ?? "—"}</td>
      <td data-label="Ghi chú">{movement.note ?? ""}</td>
    </tr>
  );
}
