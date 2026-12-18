import { useId, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeError } from "../../api/client";
import {
  dispensePrescription,
  fetchAdminPrescription,
  fetchAdminPrescriptions,
} from "../../api/prescriptions";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ClipboardListIcon, InboxIcon } from "../../components/Icons";
import { Pagination } from "../../components/Pagination";
import { PrescriptionView } from "../../components/PrescriptionView";
import { ViewDialog } from "../../components/ViewDialog";
import { doctorLabel, formatMoney } from "../../labels";
import { formatDateTime } from "../../time";
import type { AdminPrescriptionSummary, PrescriptionStatus } from "../../types";
import { useSettled } from "../../useSettled";

const PAGE_SIZE = 20;

const TABS = [
  { id: "pending", label: "Chờ phát thuốc" },
  { id: "dispensed", label: "Đã phát" },
] as const satisfies readonly { id: PrescriptionStatus; label: string }[];

/** The prescriptions doctors wrote: those waiting for their medicines, oldest first, and those
 * handed out. Handing one out takes its medicines off the stock, all of them or none. */
export function PrescriptionsSection(): ReactNode {
  const [status, setStatus] = useState<PrescriptionStatus>("pending");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const baseId = useId();
  const settled = useSettled(search);
  const listQuery = useQuery({
    queryKey: ["admin-prescriptions", status, settled, page],
    queryFn: () => fetchAdminPrescriptions(status, settled, PAGE_SIZE, page * PAGE_SIZE),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="admin-stack">
      <div className="tabs tabs--section" role="tablist" aria-label="Đơn thuốc">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            id={`${baseId}-${entry.id}-tab`}
            aria-controls={`${baseId}-panel`}
            aria-selected={status === entry.id}
            className="tabs__tab"
            onClick={() => {
              setStatus(entry.id);
              setPage(0);
            }}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <section
        className="panel"
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-${status}-tab`}
      >
        <div className="panel__header">
          <div className="panel__title">
            <span className="panel__icon" aria-hidden="true">
              <ClipboardListIcon />
            </span>
            <div>
              <h2>{status === "pending" ? "Đơn chờ phát thuốc" : "Đơn đã phát"}</h2>
              <p className="panel__subtitle">
                {listQuery.data ? `${listQuery.data.total} đơn` : "Đang tải…"}
              </p>
            </div>
          </div>
        </div>

        <div className="filter-bar">
          <label className="field filter-bar__grow">
            <span>Tìm đơn</span>
            <input
              type="search"
              maxLength={100}
              placeholder="Tên bệnh nhân hoặc mã lịch"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </label>
        </div>

        <div className="feedback">{notice ? <StatusBanner message={notice} /> : null}</div>

        {listQuery.isPending ? (
          <p className="loading" role="status">
            Đang tải đơn thuốc…
          </p>
        ) : listQuery.isError ? (
          <ErrorBanner
            {...describeError(listQuery.error)}
            onRetry={() => {
              void listQuery.refetch();
            }}
          />
        ) : listQuery.data.items.length === 0 ? (
          <div className="empty">
            <span className="empty__icon" aria-hidden="true">
              <InboxIcon />
            </span>
            <p className="empty__title">
              {settled.trim()
                ? "Không có đơn nào khớp."
                : status === "pending"
                  ? "Không có đơn nào chờ phát thuốc."
                  : "Chưa phát đơn nào."}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">
                {status === "pending" ? "Đơn chờ phát thuốc" : "Đơn đã phát"}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Bệnh nhân</th>
                  <th scope="col">Bác sĩ</th>
                  <th scope="col">{status === "pending" ? "Kê lúc" : "Phát lúc"}</th>
                  <th scope="col" className="num">
                    Số loại thuốc
                  </th>
                  <th scope="col" className="num">
                    Tiền thuốc
                  </th>
                  <th scope="col">
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {listQuery.data.items.map((summary) => (
                  <SummaryRow
                    key={summary.id}
                    summary={summary}
                    onOpen={() => {
                      setNotice(null);
                      setOpenId(summary.id);
                    }}
                  />
                ))}
              </tbody>
            </table>
            <Pagination
              label="Phân trang đơn thuốc"
              page={page}
              pageSize={PAGE_SIZE}
              total={listQuery.data.total}
              unit="đơn"
              onPageChange={setPage}
            />
          </div>
        )}
      </section>

      {openId ? (
        <PrescriptionDetail
          id={openId}
          onDispensed={(patientName) => {
            setNotice(`Đã phát thuốc cho ${patientName}.`);
            setOpenId(null);
          }}
          onClose={() => {
            setOpenId(null);
          }}
        />
      ) : null}
    </div>
  );
}

function SummaryRow({
  summary,
  onOpen,
}: {
  summary: AdminPrescriptionSummary;
  onOpen: () => void;
}): ReactNode {
  const when = summary.dispensed_at ?? summary.created_at;
  return (
    <tr>
      <td data-label="Bệnh nhân">
        <span className="cell-strong">{summary.patient_name}</span>
        <span className="cell-meta">
          Khám {formatDateTime(summary.visit.starts_at)}
          {summary.visit.booking_code ? (
            <>
              {" · "}
              <code className="booking-code">{summary.visit.booking_code}</code>
            </>
          ) : null}
        </span>
      </td>
      <td data-label="Bác sĩ">
        <span className="cell-strong">{doctorLabel(summary.doctor)}</span>
        <span className="cell-meta">{summary.doctor.specialty_name}</span>
      </td>
      <td data-label={summary.status === "pending" ? "Kê lúc" : "Phát lúc"}>
        {formatDateTime(when)}
      </td>
      <td data-label="Số loại thuốc" className="num">
        {summary.items}
      </td>
      <td data-label="Tiền thuốc" className="num">
        {formatMoney(summary.total)}
      </td>
      <td className="table__actions">
        <button
          type="button"
          className="button button--sm button--ghost"
          aria-label={`Xem đơn của ${summary.patient_name}`}
          onClick={onOpen}
        >
          {summary.status === "pending" ? "Xem và phát" : "Xem đơn"}
        </button>
      </td>
    </tr>
  );
}

function PrescriptionDetail({
  id,
  onDispensed,
  onClose,
}: {
  id: string;
  onDispensed: (patientName: string) => void;
  onClose: () => void;
}): ReactNode {
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: ["admin-prescription", id],
    queryFn: () => fetchAdminPrescription(id),
  });
  const dispense = useMutation({
    mutationFn: () => dispensePrescription(id),
    onSuccess: (prescription) => {
      queryClient.setQueryData(["admin-prescription", id], prescription);
      onDispensed(prescription.patient_name);
    },
    onSettled: () => {
      // The stock changed, or the shortage says what it is now: show it either way.
      void queryClient.invalidateQueries({ queryKey: ["admin-prescriptions"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-prescription", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-medicines"] });
      void queryClient.invalidateQueries({ queryKey: ["stock-movements"] });
    },
  });
  const prescription = detailQuery.data;

  return (
    <ViewDialog
      title={prescription ? `Đơn thuốc của ${prescription.patient_name}` : "Đơn thuốc"}
      onClose={onClose}
      wide
      actions={
        prescription?.status === "pending" ? (
          <button
            type="button"
            className="button button--primary"
            disabled={dispense.isPending}
            onClick={() => {
              dispense.mutate();
            }}
          >
            {dispense.isPending ? "Đang phát…" : "Đã phát thuốc"}
          </button>
        ) : null
      }
    >
      {detailQuery.isError ? <ErrorBanner {...describeError(detailQuery.error)} /> : null}
      {dispense.isError ? <ErrorBanner {...describeError(dispense.error)} /> : null}
      {prescription ? (
        <div className="prescription">
          <p className="form-note">
            Lần khám {formatDateTime(prescription.visit.starts_at)}
            {prescription.visit.booking_code ? ` · mã ${prescription.visit.booking_code}` : ""}
          </p>
          <PrescriptionView prescription={prescription} showStock />
        </div>
      ) : detailQuery.isPending ? (
        <p className="loading" role="status">
          Đang tải đơn thuốc…
        </p>
      ) : null}
    </ViewDialog>
  );
}
