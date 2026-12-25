import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { describeError } from "../api/client";
import { fetchMyPrescription } from "../api/prescriptions";
import { formatDateTime } from "../time";
import type { Visit } from "../types";
import { ErrorBanner } from "./Banners";
import { PrescriptionView } from "./PrescriptionView";
import { ViewDialog } from "./ViewDialog";

/** The patient reads the prescription of one of their visits. */
export function MyPrescriptionDialog({
  visit,
  onClose,
}: {
  visit: Visit;
  onClose: () => void;
}): ReactNode {
  const query = useQuery({
    queryKey: ["my-prescription", visit.id],
    queryFn: () => fetchMyPrescription(visit.id),
  });
  return (
    <ViewDialog
      title={`Đơn thuốc lần khám ${formatDateTime(visit.starts_at)}`}
      onClose={onClose}
      wide
    >
      {query.error ? <ErrorBanner {...describeError(query.error)} /> : null}
      {query.data ? (
        <>
          <PrescriptionView prescription={query.data} />
          <div className="dialog__actions no-print">
            <button
              type="button"
              className="button button--ghost"
              onClick={() => {
                window.print();
              }}
            >
              In đơn thuốc
            </button>
          </div>
        </>
      ) : null}
      {query.isPending ? (
        <p className="loading" role="status">
          Đang tải đơn thuốc…
        </p>
      ) : null}
    </ViewDialog>
  );
}
