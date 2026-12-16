import { useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchAdminPatient,
  fetchAdminPatients,
  lockPatient,
  unlockPatient,
} from "../../api/clinic";
import { ApiError, describeError } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ChevronLeftIcon, InboxIcon, UserIcon } from "../../components/Icons";
import { Pagination } from "../../components/Pagination";
import { StatusBadge } from "../../components/StatusBadge";
import { doctorLabel, GENDER_LABELS } from "../../labels";
import { ageOn, formatDate, formatDateTime } from "../../time";
import type { AdminPatient, AdminPatientDetail } from "../../types";
import { useSettled } from "../../useSettled";
import { sectionHref } from "./sections";

const PAGE_SIZE = 20;

/** Patients: the list, or one patient's page when the hash names one (`#/benh-nhan/<id>`). */
export function PatientsSection({ patientId }: { patientId?: string }): ReactNode {
  return patientId ? <PatientDetail patientId={patientId} /> : <PatientList />;
}

function AccountBadge({ patient }: { patient: AdminPatient }): ReactNode {
  return patient.is_active ? (
    <span className="badge badge--completed">Đang dùng</span>
  ) : (
    <span className="badge badge--cancelled">Đã khoá</span>
  );
}

function PatientList(): ReactNode {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const settled = useSettled(search);
  const patientsQuery = useQuery({
    queryKey: ["admin-patients", settled, page],
    queryFn: () => fetchAdminPatients(settled, PAGE_SIZE, page * PAGE_SIZE),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="panel" aria-labelledby="patients-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <UserIcon />
          </span>
          <div>
            <h2 id="patients-heading">Bệnh nhân</h2>
            <p className="panel__subtitle">
              {patientsQuery.data ? `${patientsQuery.data.total} bệnh nhân` : "Đang tải…"}
            </p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <label className="field filter-bar__grow">
          <span>Tìm bệnh nhân</span>
          <input
            type="search"
            maxLength={100}
            placeholder="Tên, số điện thoại hoặc email"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />
        </label>
      </div>

      {patientsQuery.isPending ? (
        <p className="loading" role="status">
          Đang tải bệnh nhân…
        </p>
      ) : patientsQuery.isError ? (
        <ErrorBanner
          {...describeError(patientsQuery.error)}
          onRetry={() => {
            void patientsQuery.refetch();
          }}
        />
      ) : patientsQuery.data.items.length === 0 ? (
        <div className="empty">
          <span className="empty__icon" aria-hidden="true">
            <InboxIcon />
          </span>
          <p className="empty__title">
            {settled.trim() ? "Không có bệnh nhân nào khớp." : "Chưa có bệnh nhân nào."}
          </p>
        </div>
      ) : (
        <div className="appointment-list">
          <table className="table">
            <caption className="sr-only">Bệnh nhân</caption>
            <thead>
              <tr>
                <th scope="col">Bệnh nhân</th>
                <th scope="col">Liên hệ</th>
                <th scope="col">Số lịch</th>
                <th scope="col">Khám gần nhất</th>
                <th scope="col">Tài khoản</th>
              </tr>
            </thead>
            <tbody>
              {patientsQuery.data.items.map((patient) => (
                <tr key={patient.id}>
                  <td data-label="Bệnh nhân">
                    <a className="cell-link" href={sectionHref("benh-nhan", patient.id)}>
                      {patient.full_name}
                    </a>
                    <span className="cell-meta">
                      {GENDER_LABELS[patient.gender]} · {ageOn(patient.date_of_birth)} tuổi
                    </span>
                  </td>
                  <td data-label="Liên hệ">
                    <span className="cell-strong">{patient.phone}</span>
                    <span className="cell-meta">{patient.email}</span>
                  </td>
                  <td data-label="Số lịch">{patient.visits}</td>
                  <td data-label="Khám gần nhất">
                    {patient.last_visit_at ? formatDate(patient.last_visit_at) : "Chưa khám"}
                  </td>
                  <td data-label="Tài khoản">
                    <AccountBadge patient={patient} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            label="Phân trang bệnh nhân"
            page={page}
            pageSize={PAGE_SIZE}
            total={patientsQuery.data.total}
            unit="bệnh nhân"
            onPageChange={setPage}
          />
        </div>
      )}
    </section>
  );
}

function PatientDetail({ patientId }: { patientId: string }): ReactNode {
  const queryClient = useQueryClient();
  const [confirmLock, setConfirmLock] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const patientQuery = useQuery({
    queryKey: ["admin-patient", patientId],
    queryFn: () => fetchAdminPatient(patientId),
  });
  const lockMutation = useMutation({
    mutationFn: (lock: boolean) => (lock ? lockPatient(patientId) : unlockPatient(patientId)),
    onSuccess: (patient) => {
      setConfirmLock(false);
      setNotice(
        patient.is_active
          ? `Đã mở khoá tài khoản của ${patient.full_name}.`
          : `Đã khoá tài khoản của ${patient.full_name}. Bệnh nhân đã bị đăng xuất.`,
      );
      queryClient.setQueryData<AdminPatientDetail>(["admin-patient", patientId], (current) =>
        current ? { ...current, is_active: patient.is_active } : current,
      );
      void queryClient.invalidateQueries({ queryKey: ["admin-patients"] });
    },
  });

  const back = (
    <a className="back-link" href={sectionHref("benh-nhan")}>
      <ChevronLeftIcon />
      Danh sách bệnh nhân
    </a>
  );

  if (patientQuery.isPending) {
    return (
      <div className="admin-stack">
        {back}
        <p className="loading" role="status">
          Đang tải bệnh nhân…
        </p>
      </div>
    );
  }
  if (patientQuery.isError) {
    const error = describeError(patientQuery.error);
    return (
      <div className="admin-stack">
        {back}
        <ErrorBanner
          message={
            patientQuery.error instanceof ApiError && patientQuery.error.status === 404
              ? "Không tìm thấy bệnh nhân này."
              : error.message
          }
          traceId={error.traceId}
        />
      </div>
    );
  }
  const patient = patientQuery.data;

  return (
    <div className="admin-stack">
      {back}
      <section className="panel" aria-labelledby="patient-heading">
        <div className="panel__header">
          <div className="panel__title">
            <span className="panel__icon" aria-hidden="true">
              <UserIcon />
            </span>
            <div>
              <h2 id="patient-heading">{patient.full_name}</h2>
              <p className="panel__subtitle">
                {GENDER_LABELS[patient.gender]} · {ageOn(patient.date_of_birth)} tuổi · sinh{" "}
                {formatDate(`${patient.date_of_birth}T00:00:00+07:00`)}
              </p>
            </div>
          </div>
          <AccountBadge patient={patient} />
        </div>

        <dl className="detail-list">
          <div>
            <dt>Số điện thoại</dt>
            <dd>{patient.phone}</dd>
          </div>
          <div>
            <dt>Email đăng nhập</dt>
            <dd>{patient.email}</dd>
          </div>
          <div>
            <dt>Đăng ký lúc</dt>
            <dd>{formatDateTime(patient.created_at)}</dd>
          </div>
          <div>
            <dt>Số lịch</dt>
            <dd>{patient.visits}</dd>
          </div>
        </dl>

        {notice ? <StatusBanner message={notice} /> : null}
        {lockMutation.isError ? <ErrorBanner {...describeError(lockMutation.error)} /> : null}

        <div className="panel__actions">
          {patient.is_active ? (
            <button
              type="button"
              className="button button--danger-ghost"
              onClick={() => {
                lockMutation.reset();
                setNotice(null);
                setConfirmLock(true);
              }}
            >
              Khoá tài khoản
            </button>
          ) : (
            <button
              type="button"
              className="button button--ghost"
              disabled={lockMutation.isPending}
              onClick={() => {
                setNotice(null);
                lockMutation.mutate(false);
              }}
            >
              {lockMutation.isPending ? "Đang mở khoá…" : "Mở khoá tài khoản"}
            </button>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="patient-history-heading">
        <div className="panel__header">
          <div className="panel__title">
            <div>
              <h2 id="patient-history-heading">Lịch sử khám</h2>
              <p className="panel__subtitle">Mới nhất ở trên</p>
            </div>
          </div>
        </div>
        {patient.history.length === 0 ? (
          <p className="panel__subtitle">Bệnh nhân chưa đặt lịch khám nào.</p>
        ) : (
          <div className="appointment-list">
            <table className="table">
              <caption className="sr-only">Lịch sử khám</caption>
              <thead>
                <tr>
                  <th scope="col">Thời gian</th>
                  <th scope="col">Bác sĩ</th>
                  <th scope="col">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {patient.history.map((visit) => (
                  <tr key={visit.id} className={`appointment-row appointment-row--${visit.status}`}>
                    <td data-label="Thời gian">
                      <span className="cell-time">{formatDateTime(visit.starts_at)}</span>
                      {visit.booking_code ? (
                        <span className="cell-meta">
                          <code className="booking-code">{visit.booking_code}</code>
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Bác sĩ">
                      <span className="cell-strong">{doctorLabel(visit.doctor)}</span>
                      <span className="cell-meta">{visit.doctor.specialty_name}</span>
                    </td>
                    <td data-label="Trạng thái">
                      <StatusBadge status={visit.status} cancelledBy={visit.cancelled_by} />
                      {visit.status === "cancelled" && visit.cancel_reason ? (
                        <span className="cell-meta">Lý do: {visit.cancel_reason}</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmLock}
        title={`Khoá tài khoản của ${patient.full_name}?`}
        description="Bệnh nhân bị đăng xuất ngay và không đăng nhập được cho đến khi mở khoá. Lịch đã đặt vẫn giữ nguyên."
        confirmLabel="Khoá tài khoản"
        pendingLabel="Đang khoá…"
        isPending={lockMutation.isPending}
        onConfirm={() => {
          lockMutation.mutate(true);
        }}
        onCancel={() => {
          setConfirmLock(false);
        }}
      />
    </div>
  );
}
