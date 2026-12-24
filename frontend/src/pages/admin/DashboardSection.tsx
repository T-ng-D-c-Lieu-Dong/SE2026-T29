import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAdminDashboard } from "../../api/clinic";
import { describeError } from "../../api/client";
import { ErrorBanner } from "../../components/Banners";
import { RefreshIcon } from "../../components/Icons";
import { doctorLabel, formatMoney, medicineLabel } from "../../labels";
import { sectionHref } from "./sections";

export function DashboardSection(): ReactNode {
  const query = useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: fetchAdminDashboard,
    refetchInterval: 15_000,
  });

  if (query.isPending) {
    return (
      <p className="loading" role="status">
        Đang tải số liệu tổng quan…
      </p>
    );
  }
  if (query.error) {
    return (
      <ErrorBanner
        message={describeError(query.error).message}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  const d = query.data;
  const workingToday = d.live_doctors.filter((doc) => doc.is_working_today);

  return (
    <div className="admin-stack">
      <section className="panel" aria-labelledby="dash-today-heading">
        <div className="panel__header panel__header--wrap">
          <div>
            <h2 id="dash-today-heading">Tổng quan hôm nay</h2>
            <p className="panel__subtitle">
              {d.active_doctors_count} bác sĩ · {d.active_rooms_count} phòng hoạt động ·{" "}
              {d.total_patients_count} hồ sơ bệnh nhân
            </p>
          </div>
          <button
            type="button"
            className="button button--ghost button--sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            <RefreshIcon className="button__icon" />
            Làm mới
          </button>
        </div>

        <div className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-card__label">Lịch hôm nay</span>
            <strong className="kpi-card__value">{d.today_total}</strong>
            <span className="cell-meta">
              {d.today_booked} chưa đến · {d.today_cancelled} huỷ
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Đang khám / Đang chờ</span>
            <strong className="kpi-card__value">
              {d.today_in_progress} / {d.today_checked_in}
            </strong>
            <span className="cell-meta">Theo thời gian thực</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Hoàn tất hôm nay</span>
            <strong className="kpi-card__value">{d.today_completed}</strong>
            <span className="cell-meta">{d.today_no_show} vắng mặt</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Đơn chờ phát thuốc</span>
            <strong className="kpi-card__value">{d.pending_prescriptions_count}</strong>
            <a className="cell-meta" href={sectionHref("don-thuoc")}>
              Mở mục đơn thuốc →
            </a>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Doanh thu thuốc hôm nay</span>
            <strong className="kpi-card__value">{formatMoney(d.today_pharmacy_revenue)}</strong>
            <span className="cell-meta">
              30 ngày: {formatMoney(d.last_30_days_pharmacy_revenue)}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-card__label">Lượt khám 30 ngày</span>
            <strong className="kpi-card__value">{d.last_30_days_total}</strong>
            <span className="cell-meta">
              {d.last_30_days_completed} xong · {d.last_30_days_no_show} vắng
            </span>
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="dash-live-heading">
        <h2 id="dash-live-heading">Tình trạng các phòng khám trực tiếp</h2>
        {workingToday.length === 0 ? (
          <p className="empty__hint">Hôm nay chưa có bác sĩ nào trong lịch làm việc.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Phòng / Bác sĩ</th>
                <th scope="col">Đang khám</th>
                <th scope="col">Đang chờ</th>
                <th scope="col">Giờ trống hôm nay</th>
              </tr>
            </thead>
            <tbody>
              {workingToday.map((doc) => (
                <tr key={doc.doctor_id}>
                  <td>
                    <span className="cell-strong">
                      {doc.room ?? "—"} ·{" "}
                      {doctorLabel({ title: doc.title, full_name: doc.full_name })}
                    </span>
                    <span className="cell-meta">{doc.specialty_name}</span>
                  </td>
                  <td>{doc.current_queue_number ? `STT #${doc.current_queue_number}` : "Trống"}</td>
                  <td>
                    {doc.waiting_count} người (~{doc.estimated_wait_minutes}p)
                  </td>
                  <td>
                    {doc.available_slots_today}/{doc.total_slots_today}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel" aria-labelledby="dash-lowstock-heading">
        <div className="panel__header">
          <h2 id="dash-lowstock-heading">
            Cảnh báo thuốc sắp hết ({d.low_stock_medicines.length})
          </h2>
          <a className="button button--ghost button--sm" href={sectionHref("nha-thuoc")}>
            Quản lý kho thuốc
          </a>
        </div>
        {d.low_stock_medicines.length === 0 ? (
          <p className="empty__hint">Tồn kho các thuốc hiện đều đạt ngưỡng an toàn.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Thuốc</th>
                <th scope="col">Tồn hiện tại</th>
                <th scope="col">Ngưỡng cảnh báo</th>
              </tr>
            </thead>
            <tbody>
              {d.low_stock_medicines.map((med) => (
                <tr key={med.id}>
                  <td>{medicineLabel(med)}</td>
                  <td className="allergy-warn">
                    {med.stock} {med.unit}
                  </td>
                  <td>
                    {med.low_stock_at} {med.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
