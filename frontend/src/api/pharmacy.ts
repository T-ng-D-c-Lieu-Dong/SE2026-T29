import type {
  Medicine,
  MedicineInput,
  MedicineUpdate,
  StockMovementList,
  StockMovementQuery,
} from "../types";
import { apiFetch } from "./client";

function send<T>(path: string, method: "POST" | "PATCH", body: unknown): Promise<T> {
  return apiFetch<T>(path, { method, body: JSON.stringify(body) });
}

function medicinePath(id: string, action = ""): string {
  return `/api/admin/medicines/${encodeURIComponent(id)}${action}`;
}

/** Every medicine, those no longer kept too, by name. */
export function fetchMedicines(): Promise<Medicine[]> {
  return apiFetch<Medicine[]>("/api/admin/medicines");
}

export function createMedicine(input: MedicineInput): Promise<Medicine> {
  return send<Medicine>("/api/admin/medicines", "POST", input);
}

/** Change a medicine, or stop keeping it (is_active false); never its stock. */
export function updateMedicine(id: string, changes: MedicineUpdate): Promise<Medicine> {
  return send<Medicine>(medicinePath(id), "PATCH", changes);
}

/** Units received from a supplier. */
export function importStock(id: string, quantity: number, note: string | null): Promise<Medicine> {
  return send<Medicine>(medicinePath(id, "/import"), "POST", { quantity, note });
}

/** The stock a count found, and why it differs from the books. */
export function countStock(id: string, stock: number, note: string): Promise<Medicine> {
  return send<Medicine>(medicinePath(id, "/count"), "POST", { stock, note });
}

export function fetchStockMovements(query: StockMovementQuery): Promise<StockMovementList> {
  const params = new URLSearchParams({
    limit: String(query.limit),
    offset: String(query.offset),
  });
  if (query.medicineId) params.set("medicine_id", query.medicineId);
  if (query.kind) params.set("kind", query.kind);
  return apiFetch<StockMovementList>(`/api/admin/stock-movements?${params.toString()}`);
}
