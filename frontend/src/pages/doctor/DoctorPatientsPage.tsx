import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { describeError } from "../../api/client";
import { fetchDoctorPatientHistory, fetchDoctorPatients } from "../../api/medicalRecords";
import { ErrorBanner } from "../../components/Banners";
import { Pagination } from "../../components/Pagination";
import { GENDER_LABELS } from "../../labels";
import { ageOn, formatDate } from "../../time";
import type { Account } from "../../types";
import { DoctorLayout } from "./DoctorLayout";

const PAGE_SIZE = 15;

export function DoctorPatientsPage({ account }: { account: Account }): ReactNode {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const patientsQuery = useQuery({
    queryKey: ["doctor-patients", search.trim(), page],
    queryFn: () => fetchDoctorPatients(search.trim(), PAGE_SIZE, page * PAGE_SIZE),
  });

  const historyQuery = useQuery({
    queryKey: ["doctor-patient-history", selectedId],
    queryFn: () => fetchDoctorPatientHistory(selectedId ?? ""),
    enabled: selectedId !== null,
  });

  return (
    <DoctorLayout
      account={account}
      section="patients"
      title="Bệnh nhân đã khám"
      subtitle="Tra cứu hồ sơ và lịch sử khám bệnh nhân của bạn"
    >
      <main className="container layout layout--single">
        <section className="panel" aria-labelledby="doc-patients-heading">
          <div className="panel__header panel__header--wrap">
            <div>
              <h2 id="doc-patients-heading">Danh sách bệnh nhân</h2>
              <p className="panel__subtitle">
                {patientsQuery.data ? `${patientsQuery.data.total} bệnh nhân` : " "}
              </p>
            </div>
            <label className="search-inline">
              <span className="sr-only">Tìm bệnh nhân theo tên</span>
              <input
                type="search"
                placeholder="Tìm tên bệnh nhân…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
            </label>
          </div>

          {patientsQuery.isPending ? (
            <p className="loading" role="status">
              Đang tải danh sách bệnh nhân…
            </p>
          ) : patientsQuery.error ? (
            <ErrorBanner message={describeError(patientsQuery.error).message} />
          ) : !patientsQuery.data || patientsQuery.data.items.length === 0 ? (
            <p className="empty__hint">Chưa có bệnh nhân nào.</p>
          ) : (
            <>
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Bệnh nhân</th>
                    <th scope="col">Số lượt</th>
                    <th scope="col">Lần khám gần nhất</th>
                    <th scope="col">
                      <span className="sr-only">Thao tác</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {patientsQuery.data.items.map((patient) => (
                    <tr key={patient.id}>
                      <td>
                        <span className="cell-strong">{patient.full_name}</span>
                        <span className="cell-meta">
                          {ageOn(patient.date_of_birth)} tuổi · {GENDER_LABELS[patient.gender]}
                        </span>
                        {patient.allergies ? (
                          <span className="cell-meta allergy-warn">
                            Dị ứng: {patient.allergies}
                          </span>
                        ) : null}
                      </td>
                      <td>{patient.visits_count}</td>
                      <td>{patient.last_visit_at ? formatDate(patient.last_visit_at) : "—"}</td>
                      <td className="table__actions">
                        <button
                          type="button"
                          className="button button--ghost button--sm"
                          onClick={() => {
                            setSelectedId(patient.id);
                          }}
                        >
                          Xem lịch sử
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={patientsQuery.data.total}
                label="Phân trang bệnh nhân"
                unit="bệnh nhân"
                onPageChange={setPage}
              />
            </>
          )}
        </section>

        {selectedId ? (
          <div className="dialog-overlay">
            <div className="dialog dialog--wide" role="dialog" aria-modal="true">
              <div className="dialog__title-row">
                <h2>
                  {historyQuery.data
                    ? `Lịch sử khám: ${historyQuery.data.patient.full_name}`
                    : "Đang tải lịch sử…"}
                </h2>
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  onClick={() => {
                    setSelectedId(null);
                  }}
                >
                  Đóng
                </button>
              </div>
              {historyQuery.isPending ? (
                <p className="loading">Đang tải…</p>
              ) : historyQuery.error ? (
                <ErrorBanner message={describeError(historyQuery.error).message} />
              ) : historyQuery.data ? (
                <ul className="history-list">
                  {historyQuery.data.visits.length === 0 ? (
                    <li className="empty__hint">Chưa có lượt khám hoàn tất nào.</li>
                  ) : (
                    historyQuery.data.visits.map((v) => (
                      <li key={v.appointment_id} className="history-item">
                        <div className="history-item__head">
                          <strong>{formatDate(v.starts_at)}</strong>
                          <span>
                            {v.doctor_name} · {v.specialty_name}
                          </span>
                        </div>
                        {v.medical_record?.diagnosis ? (
                          <p className="history-item__diag">
                            Chẩn đoán: {v.medical_record.diagnosis}
                          </p>
                        ) : null}
                        {v.medical_record?.treatment_plan ? (
                          <p className="cell-meta">Dặn dò: {v.medical_record.treatment_plan}</p>
                        ) : null}
                        {v.prescription ? (
                          <p className="cell-meta">
                            Đơn thuốc: {v.prescription.items.map((m) => m.name).join(", ") || "—"}
                          </p>
                        ) : null}
                      </li>
                    ))
                  )}
                </ul>
              ) : null}
            </div>
          </div>
        ) : null}
      </main>
    </DoctorLayout>
  );
}
