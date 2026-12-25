import { useId, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cancelVisitForClinic, fetchAdminVisits, fetchAllDoctors } from "../../api/clinic";
import { describeError } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { FormDialog } from "../../components/FormDialog";
import { InboxIcon } from "../../components/Icons";
import { Pagination } from "../../components/Pagination";
import { StatusBadge } from "../../components/StatusBadge";
import { WalkInBookingModal } from "../../components/WalkInBookingModal";
import { doctorLabel } from "../../labels";
import { addDays, formatDateTime, todayInBookingZone } from "../../time";
import type { AdminVisitQuery, Doctor, StaffVisit, VisitStatus } from "../../types";
import { useSettled } from "../../useSettled";
import { ScheduleTab } from "./ScheduleTab";

const PAGE_SIZE = 20;

const TABS = [
  { id: "lich", label: "Lịch khám" },
  { id: "da-huy", label: "Lịch đã huỷ" },
  { id: "gio-lam", label: "Giờ làm và ngày nghỉ" },
] as const;

type VisitsTab = (typeof TABS)[number]["id"];

const STATUS_CHOICES: { value: VisitStatus; label: string }[] = [
  { value: "booked", label: "Đã đặt" },
  { value: "checked_in", label: "Đã đến" },
  { value: "in_progress", label: "Đang khám" },
  { value: "completed", label: "Đã khám" },
  { value: "no_show", label: "Vắng mặt" },
  { value: "cancelled", label: "Đã huỷ" },
];

/** Every doctor's visits, the cancelled ones with who cancelled them and why, and each doctor's
 * weekly hours and time off. The administrator may cancel a booked visit for the clinic. */
export function VisitsSection(): ReactNode {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<VisitsTab>("lich");
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInNotice, setWalkInNotice] = useState<string | null>(null);
  const baseId = useId();
  const doctorsQuery = useQuery({ queryKey: ["admin-doctors"], queryFn: fetchAllDoctors });
  const doctors = doctorsQuery.data ?? [];

  return (
    <div className="admin-stack">
      <div className="visits-toolbar">
        <div className="tabs tabs--section" role="tablist" aria-label="Lịch khám">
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
        <button
          type="button"
          className="button button--primary button--sm"
          onClick={() => {
            setWalkInNotice(null);
            setShowWalkIn(true);
          }}
        >
          + Đặt lịch tại quầy
        </button>
      </div>
      {walkInNotice ? <StatusBanner message={walkInNotice} /> : null}
      <div role="tabpanel" id={`${baseId}-${tab}-panel`} aria-labelledby={`${baseId}-${tab}-tab`}>
        {tab === "lich" ? <VisitsTabPanel doctors={doctors} /> : null}
        {tab === "da-huy" ? <CancelledTabPanel doctors={doctors} /> : null}
        {tab === "gio-lam" ? <ScheduleTab doctors={doctors} /> : null}
      </div>
      {showWalkIn ? (
        <WalkInBookingModal
          onSuccess={(created) => {
            setShowWalkIn(false);
            setWalkInNotice(
              `Đã tạo lịch tại quầy (${created.booking_code ?? "—"})${
                created.queue_number ? ` · STT #${created.queue_number}` : ""
              }.`,
            );
            void queryClient.invalidateQueries({ queryKey: ["admin-visits"] });
          }}
          onClose={() => {
            setShowWalkIn(false);
          }}
        />
      ) : null}
    </div>
  );
}

interface Filters {
  dateFrom: string;
  dateTo: string;
  doctorId: string;
  status: VisitStatus | "";
  search: string;
}

/** The visits a filter finds, a page at a time; the page goes back to the first on a change. */
function useVisitPage(filters: Filters, page: number) {
  const search = useSettled(filters.search);
  const query: AdminVisitQuery = {
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    doctorId: filters.doctorId || undefined,
    status: filters.status || undefined,
    search,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  };
  return useQuery({
    queryKey: ["admin-visits", query],
    queryFn: () => fetchAdminVisits(query),
    placeholderData: keepPreviousData,
  });
}

function VisitsTabPanel({ doctors }: { doctors: Doctor[] }): ReactNode {
  const queryClient = useQueryClient();
  const today = todayInBookingZone();
  const [filters, setFilters] = useState<Filters>({
    dateFrom: today,
    dateTo: addDays(today, 6),
    doctorId: "",
    status: "",
    search: "",
  });
  const [page, setPage] = useState(0);
  const [target, setTarget] = useState<StaffVisit | null>(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const visitsQuery = useVisitPage(filters, page);
  const cancelMutation = useMutation({
    mutationFn: ({ visit, text }: { visit: StaffVisit; text: string }) =>
      cancelVisitForClinic(visit.id, text.trim() === "" ? null : text.trim()),
    onSuccess: (visit) => {
      setNotice(
        `Đã huỷ lịch của ${visit.patient?.full_name ?? "bệnh nhân"} lúc ${formatDateTime(visit.starts_at)}.`,
      );
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-visits"] });
    },
  });

  function change(next: Partial<Filters>): void {
    setFilters((current) => ({ ...current, ...next }));
    setPage(0);
  }

  return (
    <section className="panel" aria-labelledby="admin-visits-heading">
      <div className="panel__header">
        <div className="panel__title">
          <div>
            <h2 id="admin-visits-heading">Lịch khám</h2>
            <p className="panel__subtitle">
              {visitsQuery.data ? `${visitsQuery.data.total} lịch khám` : "Đang tải…"}
            </p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <label className="field">
          <span>Từ ngày</span>
          <input
            type="date"
            value={filters.dateFrom}
            onChange={(event) => {
              change({ dateFrom: event.target.value });
            }}
          />
        </label>
        <label className="field">
          <span>Đến ngày</span>
          <input
            type="date"
            value={filters.dateTo}
            min={filters.dateFrom || undefined}
            onChange={(event) => {
              change({ dateTo: event.target.value });
            }}
          />
        </label>
        <DoctorFilter
          doctors={doctors}
          value={filters.doctorId}
          onChange={(doctorId) => {
            change({ doctorId });
          }}
        />
        <label className="field">
          <span>Trạng thái</span>
          <select
            value={filters.status}
            onChange={(event) => {
              change({ status: event.target.value as VisitStatus | "" });
            }}
          >
            <option value="">Mọi trạng thái</option>
            {STATUS_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
        <PatientSearch
          value={filters.search}
          onChange={(search) => {
            change({ search });
          }}
        />
      </div>

      {notice ? <StatusBanner message={notice} /> : null}

      <VisitTable
        caption="Lịch khám"
        query={visitsQuery}
        page={page}
        onPageChange={setPage}
        emptyText="Không có lịch khám nào khớp."
        columns={["Thời gian", "Bệnh nhân", "Bác sĩ", "Trạng thái", ""]}
        renderRow={(visit) => (
          <>
            <TimeCell visit={visit} />
            <PatientCell visit={visit} />
            <DoctorCell visit={visit} />
            <td data-label="Trạng thái">
              <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
            </td>
            <td className="table__actions">
              {visit.status === "booked" ? (
                <button
                  type="button"
                  className="button button--sm button--danger-ghost"
                  aria-label={`Huỷ lịch của ${visit.patient?.full_name ?? "bệnh nhân"} lúc ${formatDateTime(visit.starts_at)}`}
                  onClick={() => {
                    cancelMutation.reset();
                    setReason("");
                    setNotice(null);
                    setTarget(visit);
                  }}
                >
                  Huỷ lịch
                </button>
              ) : null}
            </td>
          </>
        )}
      />

      <FormDialog
        open={target !== null}
        title="Huỷ lịch khám này?"
        submitLabel="Huỷ lịch"
        pendingLabel="Đang huỷ…"
        cancelLabel="Đóng"
        tone="danger"
        isPending={cancelMutation.isPending}
        error={cancelMutation.isError ? describeError(cancelMutation.error) : null}
        onSubmit={() => {
          if (target) {
            cancelMutation.mutate({ visit: target, text: reason });
          }
        }}
        onCancel={() => {
          setTarget(null);
        }}
      >
        {target ? (
          <p className="dialog__text">
            Lịch của <strong>{target.patient?.full_name ?? "bệnh nhân"}</strong> với{" "}
            <strong>{doctorLabel(target.doctor)}</strong> lúc{" "}
            <strong>{formatDateTime(target.starts_at)}</strong> sẽ bị huỷ. Bệnh nhân thấy lịch do
            phòng khám huỷ.
          </p>
        ) : null}
        <label className="field">
          <span>Lý do (không bắt buộc, bệnh nhân sẽ thấy)</span>
          <textarea
            name="cancel_reason"
            rows={3}
            maxLength={200}
            placeholder="Ví dụ: Bác sĩ đi hội chẩn"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
        </label>
      </FormDialog>
    </section>
  );
}

function CancelledTabPanel({ doctors }: { doctors: Doctor[] }): ReactNode {
  const [filters, setFilters] = useState<Filters>({
    dateFrom: "",
    dateTo: "",
    doctorId: "",
    status: "cancelled",
    search: "",
  });
  const [page, setPage] = useState(0);
  const visitsQuery = useVisitPage(filters, page);

  function change(next: Partial<Filters>): void {
    setFilters((current) => ({ ...current, ...next }));
    setPage(0);
  }

  return (
    <section className="panel" aria-labelledby="admin-cancelled-heading">
      <div className="panel__header">
        <div className="panel__title">
          <div>
            <h2 id="admin-cancelled-heading">Lịch đã huỷ</h2>
            <p className="panel__subtitle">Mới huỷ nhất ở trên, kèm người huỷ và lý do</p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <DoctorFilter
          doctors={doctors}
          value={filters.doctorId}
          onChange={(doctorId) => {
            change({ doctorId });
          }}
        />
        <PatientSearch
          value={filters.search}
          onChange={(search) => {
            change({ search });
          }}
        />
      </div>

      <VisitTable
        caption="Lịch đã huỷ"
        query={visitsQuery}
        page={page}
        onPageChange={setPage}
        emptyText="Chưa có lịch nào bị huỷ."
        columns={["Lịch khám", "Bệnh nhân", "Bác sĩ", "Người huỷ", "Lý do"]}
        renderRow={(visit) => (
          <>
            <TimeCell visit={visit} />
            <PatientCell visit={visit} />
            <DoctorCell visit={visit} />
            <td data-label="Người huỷ">
              <span className="cell-strong">
                {visit.cancelled_by === "clinic" ? "Phòng khám" : "Bệnh nhân"}
              </span>
              {visit.cancelled_at ? (
                <span className="cell-meta">{formatDateTime(visit.cancelled_at)}</span>
              ) : null}
            </td>
            <td data-label="Lý do">
              <span className="cell-reason">{visit.cancel_reason ?? "Không ghi"}</span>
            </td>
          </>
        )}
      />
    </section>
  );
}

function DoctorFilter({
  doctors,
  value,
  onChange,
}: {
  doctors: Doctor[];
  value: string;
  onChange: (doctorId: string) => void;
}): ReactNode {
  return (
    <label className="field">
      <span>Bác sĩ</span>
      <select
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        <option value="">Mọi bác sĩ</option>
        {doctors.map((doctor) => (
          <option key={doctor.id} value={doctor.id}>
            {doctorLabel(doctor)}
          </option>
        ))}
      </select>
    </label>
  );
}

function PatientSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (search: string) => void;
}): ReactNode {
  return (
    <label className="field filter-bar__grow">
      <span>Tìm bệnh nhân</span>
      <input
        type="search"
        maxLength={100}
        placeholder="Tên, số điện thoại hoặc mã lịch"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

function TimeCell({ visit }: { visit: StaffVisit }): ReactNode {
  return (
    <td data-label="Thời gian">
      <span className="cell-time">{formatDateTime(visit.starts_at)}</span>
      {visit.booking_code ? (
        <span className="cell-meta">
          <code className="booking-code">{visit.booking_code}</code>
        </span>
      ) : null}
    </td>
  );
}

function PatientCell({ visit }: { visit: StaffVisit }): ReactNode {
  return (
    <td data-label="Bệnh nhân">
      <span className="cell-strong">{visit.patient?.full_name ?? "—"}</span>
      {visit.patient?.phone ? <span className="cell-meta">{visit.patient.phone}</span> : null}
    </td>
  );
}

function DoctorCell({ visit }: { visit: StaffVisit }): ReactNode {
  return (
    <td data-label="Bác sĩ">
      <span className="cell-strong">{doctorLabel(visit.doctor)}</span>
      <span className="cell-meta">
        {visit.doctor.specialty_name}
        {visit.doctor.room ? ` · ${visit.doctor.room}` : ""}
      </span>
    </td>
  );
}

interface VisitTableProps {
  caption: string;
  query: ReturnType<typeof useVisitPage>;
  page: number;
  onPageChange: (page: number) => void;
  emptyText: string;
  columns: string[];
  renderRow: (visit: StaffVisit) => ReactNode;
}

function VisitTable({
  caption,
  query,
  page,
  onPageChange,
  emptyText,
  columns,
  renderRow,
}: VisitTableProps): ReactNode {
  if (query.isPending) {
    return (
      <p className="loading" role="status">
        Đang tải lịch khám…
      </p>
    );
  }
  if (query.isError) {
    const error = describeError(query.error);
    return (
      <ErrorBanner
        message={error.message}
        traceId={error.traceId}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  const { items, total } = query.data;
  if (items.length === 0) {
    return (
      <div className="empty">
        <span className="empty__icon" aria-hidden="true">
          <InboxIcon />
        </span>
        <p className="empty__title">{emptyText}</p>
      </div>
    );
  }

  return (
    <div className="appointment-list">
      <table className="table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={index} scope="col">
                {column === "" ? <span className="sr-only">Thao tác</span> : column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((visit) => (
            <tr key={visit.id} className={`appointment-row appointment-row--${visit.status}`}>
              {renderRow(visit)}
            </tr>
          ))}
        </tbody>
      </table>

      <Pagination
        label={`Phân trang ${caption.toLowerCase()}`}
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        unit="lịch"
        onPageChange={onPageChange}
      />
    </div>
  );
}
