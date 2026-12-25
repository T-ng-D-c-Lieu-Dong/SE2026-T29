import type { ReactNode } from "react";
import type { VisitStatus } from "../types";

const STATUS_LABELS: Record<VisitStatus, string> = {
  booked: "Đã đặt",
  checked_in: "Đã đến",
  in_progress: "Đang khám",
  completed: "Đã khám",
  no_show: "Vắng mặt",
  cancelled: "Đã huỷ",
};

interface StatusBadgeProps {
  status: VisitStatus;
  cancelledBy?: "patient" | "clinic" | null;
}

export function StatusBadge({ status, cancelledBy }: StatusBadgeProps): ReactNode {
  const label =
    status === "cancelled" && cancelledBy === "clinic" ? "Phòng khám huỷ" : STATUS_LABELS[status];
  return <span className={`badge badge--${status}`}>{label}</span>;
}
