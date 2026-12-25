import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { describeError } from "../../api/client";
import { fetchDoctorStats } from "../../api/doctor";
import { ErrorBanner } from "../../components/Banners";
import { formatDate } from "../../time";
import type { Account } from "../../types";
import { DoctorLayout } from "./DoctorLayout";

const PERIODS = [7, 30, 90] as const;

export function DoctorStatsPage({ account }: { account: Account }): ReactNode {
  const [days, setDays] = useState<number>(30);
  const statsQuery = useQuery({
    queryKey: ["doctor-stats", days],
    queryFn: () => fetchDoctorStats(days),
  });
  const stats = statsQuery.data;

  return (
    <DoctorLayout
      account={account}
      section="stats"
      title="Thống kê cá nhân"
      subtitle="Tổng quan số ca khám, tỷ lệ hoàn tất và vắng mặt"
    >
      <main className="container layout layout--single">
        <section className="panel" aria-labelledby="stats-heading">
          <div className="panel__header panel__header--wrap">
            <div>
              <h2 id="stats-heading">Hiệu suất khám bệnh</h2>
              <p className="panel__subtitle">Tổng hợp trong {days} ngày gần nhất</p>
            </div>
            <div className="filter-tabs" role="tablist" aria-label="Khoảng thời gian">
              {PERIODS.map((period) => (
                <button
                  key={period}
                  type="button"
                  role="tab"
                  aria-selected={days === period}
                  className={`filter-tab${days === period ? " filter-tab--active" : ""}`}
                  onClick={() => {
                    setDays(period);
                  }}
                >
                  {period} ngày
                </button>
              ))}
            </div>
          </div>

          {statsQuery.isPending ? (
            <p className="loading" role="status">
              Đang tải thống kê…
            </p>
          ) : statsQuery.error ? (
            <ErrorBanner message={describeError(statsQuery.error).message} />
          ) : stats ? (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-card__label">Tổng lịch ({days} ngày)</span>
                  <strong className="kpi-card__value">{stats.total_visits}</strong>
                </div>
                <div className="kpi-card">
                  <span className="kpi-card__label">Đã hoàn tất</span>
                  <strong className="kpi-card__value">{stats.completed}</strong>
                  <span className="cell-meta">Tỷ lệ: {stats.completion_rate}%</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-card__label">Vắng mặt (No-show)</span>
                  <strong className="kpi-card__value">{stats.no_show}</strong>
                  <span className="cell-meta">Tỷ lệ: {stats.no_show_rate}%</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-card__label">Đã huỷ</span>
                  <strong className="kpi-card__value">{stats.cancelled}</strong>
                </div>
                <div className="kpi-card">
                  <span className="kpi-card__label">Hôm nay</span>
                  <strong className="kpi-card__value">
                    {stats.today_completed}/{stats.today_total}
                  </strong>
                  <span className="cell-meta">{stats.today_waiting} đang chờ</span>
                </div>
              </div>

              <h3 className="section-subheading">Chi tiết theo ngày</h3>
              {stats.daily.length === 0 ? (
                <p className="empty__hint">Chưa có lịch khám nào trong khoảng thời gian này.</p>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Ngày</th>
                      <th scope="col">Tổng</th>
                      <th scope="col">Hoàn tất</th>
                      <th scope="col">Vắng mặt</th>
                      <th scope="col">Đã huỷ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.daily.map((row) => (
                      <tr key={row.date}>
                        <td>{formatDate(row.date)}</td>
                        <td>{row.total}</td>
                        <td>{row.completed}</td>
                        <td>{row.no_show}</td>
                        <td>{row.cancelled}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          ) : null}
        </section>
      </main>
    </DoctorLayout>
  );
}
