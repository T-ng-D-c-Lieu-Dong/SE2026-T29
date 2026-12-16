import type { ReactNode } from "react";
import { doctorLabel, formatMoney, PRESCRIPTION_STATUS_LABELS } from "../labels";
import { formatDateTime } from "../time";
import type { AdminPrescriptionItem, PrescriptionItem, PrescriptionStatus } from "../types";

export function PrescriptionStatusBadge({ status }: { status: PrescriptionStatus }): ReactNode {
  return (
    <span className={status === "dispensed" ? "badge badge--completed" : "badge badge--booked"}>
      {PRESCRIPTION_STATUS_LABELS[status]}
    </span>
  );
}

function itemLabel(item: { name: string; strength: string | null }): string {
  return item.strength ? `${item.name} ${item.strength}` : item.name;
}

/** How to take a medicine: "Uống 1 viên sau ăn · 5 ngày". */
function usageText(item: PrescriptionItem): string {
  return [item.usage, item.days ? `${item.days} ngày` : null].filter(Boolean).join(" · ") || "—";
}

interface PrescriptionViewProps {
  prescription: {
    status: PrescriptionStatus;
    diagnosis: string;
    advice: string | null;
    doctor: { title: string | null; full_name: string };
    items: (PrescriptionItem | AdminPrescriptionItem)[];
    total: number;
    created_at: string;
    dispensed_at: string | null;
  };
  /** Show how many units of each medicine the pharmacy has, and which fall short. */
  showStock?: boolean;
}

/** A prescription to read: the diagnosis, each medicine and how to take it, the advice. */
export function PrescriptionView({
  prescription,
  showStock = false,
}: PrescriptionViewProps): ReactNode {
  return (
    <div className="prescription">
      <dl className="detail-list">
        <div>
          <dt>Chẩn đoán</dt>
          <dd>{prescription.diagnosis}</dd>
        </div>
        <div>
          <dt>Bác sĩ</dt>
          <dd>{doctorLabel(prescription.doctor)}</dd>
        </div>
        <div>
          <dt>Ngày kê</dt>
          <dd>{formatDateTime(prescription.created_at)}</dd>
        </div>
        <div>
          <dt>Trạng thái</dt>
          <dd>
            <PrescriptionStatusBadge status={prescription.status} />
            {prescription.dispensed_at ? ` ${formatDateTime(prescription.dispensed_at)}` : ""}
          </dd>
        </div>
      </dl>

      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">Thuốc trong đơn</caption>
          <thead>
            <tr>
              <th scope="col">Thuốc</th>
              <th scope="col" className="num">
                Số lượng
              </th>
              <th scope="col">Cách dùng</th>
              {showStock ? (
                <th scope="col" className="num">
                  Trong kho
                </th>
              ) : null}
              <th scope="col" className="num">
                Thành tiền
              </th>
            </tr>
          </thead>
          <tbody>
            {prescription.items.map((item) => {
              const inStock = "in_stock" in item ? item.in_stock : null;
              const short =
                showStock && prescription.status === "pending" && inStock !== null
                  ? inStock < item.quantity
                  : false;
              return (
                <tr key={item.medicine_id}>
                  <td data-label="Thuốc">
                    <strong>{itemLabel(item)}</strong>
                  </td>
                  <td data-label="Số lượng" className="num">
                    {item.quantity} {item.unit}
                  </td>
                  <td data-label="Cách dùng">{usageText(item)}</td>
                  {showStock ? (
                    <td data-label="Trong kho" className="num">
                      <span className="stock-cell">
                        {short ? <span className="badge badge--out">Thiếu</span> : null}
                        {inStock} {item.unit}
                      </span>
                    </td>
                  ) : null}
                  <td data-label="Thành tiền" className="num">
                    {formatMoney(item.amount)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="prescription__total">
        Tổng tiền thuốc: <strong>{formatMoney(prescription.total)}</strong>
      </p>
      {prescription.advice ? (
        <p className="prescription__advice">
          <strong>Lời dặn:</strong> {prescription.advice}
        </p>
      ) : null}
    </div>
  );
}
