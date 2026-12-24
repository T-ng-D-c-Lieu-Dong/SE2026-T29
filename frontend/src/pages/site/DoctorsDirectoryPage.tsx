import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchSpecialties } from "../../api/clinic";
import { describeError } from "../../api/client";
import { fetchDoctorDirectory } from "../../api/patientExperience";
import { ErrorBanner } from "../../components/Banners";
import { DoctorDirectoryCard } from "../../components/DoctorDirectoryCard";
import { InboxIcon } from "../../components/Icons";
import { CardSkeletonList } from "../../components/Skeleton";
import { SYMPTOM_SHORTCUTS } from "../../clinicInfo";
import { useHash } from "../../hashRoute";
import type { Account, DirectorySort } from "../../types";
import { siteQueryFromHash } from "./routes";
import { SiteFrame } from "./SiteFrame";

/** Filterable doctor & price directory with inline BookingCare/Zocdoc clickable time slots. */
export function DoctorsDirectoryPage({ account }: { account?: Account }): ReactNode {
  const hash = useHash();
  const initialQuery = siteQueryFromHash(hash);

  const [specialtyId, setSpecialtyId] = useState(() => initialQuery.get("specialty") ?? "");
  const [search, setSearch] = useState(() => initialQuery.get("q") ?? "");
  const [availableToday, setAvailableToday] = useState(false);
  const [onlyInsurance, setOnlyInsurance] = useState(false);
  const [sort, setSort] = useState<DirectorySort>("soonest");

  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const directoryQuery = useQuery({
    queryKey: [
      "doctor-directory",
      specialtyId,
      search.trim(),
      availableToday,
      onlyInsurance,
      sort,
    ],
    queryFn: () =>
      fetchDoctorDirectory({
        specialtyId: specialtyId || undefined,
        q: search.trim() || undefined,
        availableToday,
        acceptsInsurance: onlyInsurance ? true : undefined,
        sort,
      }),
  });

  const items = directoryQuery.data ?? [];

  return (
    <SiteFrame
      account={account}
      page="doctors"
      title="Đội ngũ bác sĩ & Lịch khám"
      subtitle="Lọc theo triệu chứng, chuyên khoa, BHYT, giá khám và bấm chọn giờ trống trực tiếp."
    >
      <main className="container layout layout--single">
        <section className="panel directory-filters" aria-label="Bộ lọc bác sĩ">
          <div className="directory-filters__row">
            <label className="field directory-filters__search">
              <span>Tìm triệu chứng, chuyên khoa hoặc bác sĩ</span>
              <input
                type="search"
                placeholder="Ví dụ: đau ngực, sốt, viêm xoang, Nguyễn Văn An…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
              />
            </label>

            <label className="field">
              <span>Chuyên khoa</span>
              <select
                value={specialtyId}
                onChange={(event) => {
                  setSpecialtyId(event.target.value);
                }}
              >
                <option value="">Tất cả chuyên khoa</option>
                {specialtiesQuery.data?.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Sắp xếp theo</span>
              <select
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as DirectorySort);
                }}
              >
                <option value="soonest">Lịch trống sớm nhất</option>
                <option value="rating">Đánh giá cao nhất</option>
                <option value="fee_asc">Giá khám thấp → cao</option>
                <option value="fee_desc">Giá khám cao → thấp</option>
                <option value="experience">Kinh nghiệm nhiều nhất</option>
              </select>
            </label>
          </div>

          <div className="directory-filters__toggles">
            <button
              type="button"
              aria-pressed={availableToday}
              className={`choice-chip${availableToday ? " choice-chip--active" : ""}`}
              onClick={() => {
                setAvailableToday((prev) => !prev);
              }}
            >
              Còn lịch hôm nay
            </button>
            <button
              type="button"
              aria-pressed={onlyInsurance}
              className={`choice-chip${onlyInsurance ? " choice-chip--active" : ""}`}
              onClick={() => {
                setOnlyInsurance((prev) => !prev);
              }}
            >
              Hỗ trợ BHYT
            </button>
            <span className="directory-filters__divider" aria-hidden="true" />
            {SYMPTOM_SHORTCUTS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                className={`choice-chip${search === chip.query ? " choice-chip--active" : ""}`}
                onClick={() => {
                  setSearch(search === chip.query ? "" : chip.query);
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </section>

        <section className="directory-results" aria-label="Danh sách bác sĩ phù hợp">
          <div className="directory-results__meta">
            <p>
              {directoryQuery.isPending
                ? "Đang tìm bác sĩ phù hợp…"
                : `Tìm thấy ${items.length} bác sĩ đang nhận lịch`}
            </p>
            {specialtyId || search || availableToday || onlyInsurance ? (
              <button
                type="button"
                className="button button--ghost button--sm"
                onClick={() => {
                  setSpecialtyId("");
                  setSearch("");
                  setAvailableToday(false);
                  setOnlyInsurance(false);
                }}
              >
                Xoá bộ lọc
              </button>
            ) : null}
          </div>

          {directoryQuery.isPending ? (
            <CardSkeletonList count={4} />
          ) : directoryQuery.error ? (
            <ErrorBanner
              message={describeError(directoryQuery.error).message}
              onRetry={() => {
                void directoryQuery.refetch();
              }}
            />
          ) : items.length === 0 ? (
            <div className="panel empty">
              <span className="empty__icon" aria-hidden="true">
                <InboxIcon />
              </span>
              <p className="empty__title">Không tìm thấy bác sĩ khớp bộ lọc hiện tại.</p>
              <p className="empty__hint">
                Thử bỏ lọc "Còn lịch hôm nay" hoặc xoá từ khoá để xem toàn bộ chuyên khoa.
              </p>
            </div>
          ) : (
            <ul className="doctor-directory-list">
              {items.map((doctor) => (
                <li key={doctor.id}>
                  <DoctorDirectoryCard doctor={doctor} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </SiteFrame>
  );
}
