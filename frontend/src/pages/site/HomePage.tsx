import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDoctors, fetchSpecialties, listVisits } from "../../api/clinic";
import { describeError } from "../../api/client";
import { fetchClinicLiveStatus } from "../../api/live";
import { fetchDoctorDirectory } from "../../api/patientExperience";
import { ErrorBanner } from "../../components/Banners";
import { ClinicFaq } from "../../components/ClinicFaq";
import { DoctorAvatar } from "../../components/DoctorAvatar";
import { DoctorDirectoryCard } from "../../components/DoctorDirectoryCard";
import {
  ArrowRightIcon,
  CalendarCheckIcon,
  CheckCircleIcon,
  ClipboardListIcon,
  ClockIcon,
  MapPinIcon,
  PhoneIcon,
  StethoscopeIcon,
  UserIcon,
} from "../../components/Icons";
import { CardSkeletonList } from "../../components/Skeleton";
import { SpecialtyIcon } from "../../components/SpecialtyIcon";
import { CLINIC_INFO, hotlineHref, SYMPTOM_SHORTCUTS } from "../../clinicInfo";
import { goTo } from "../../hashRoute";
import { doctorLabel, formatMoney } from "../../labels";
import { formatDateTime } from "../../time";
import type { Account, Doctor, DoctorDirectoryItem } from "../../types";
import { doctorDetailHref, siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

const BOOKING_STEPS = [
  {
    title: "Tìm theo triệu chứng hoặc bác sĩ",
    detail: "Xem rõ kinh nghiệm, giá khám, đánh giá xác thực và khung giờ trống ngay trên thẻ.",
  },
  {
    title: "Chạm chọn giờ trống theo thời gian thực",
    detail: "Hệ thống tự giữ chỗ 5 phút để không bị trùng lịch trong lúc bạn xác nhận.",
  },
  {
    title: "Nhận phiếu khám QR & vào thẳng phòng",
    detail: "Đưa mã QR cho lễ tân quét để nhận số thứ tự, theo dõi hàng đợi trực tiếp trên web.",
  },
];

/** The landing experience: smart symptom/doctor search, live clinic board, specialties,
 * BookingCare-style doctor cards with inline slots, and clinic FAQ. */
export function HomePage({ account }: { account?: Account }): ReactNode {
  const [heroSearch, setHeroSearch] = useState("");
  const [doctorQuery, setDoctorQuery] = useState("");

  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const doctorsQuery = useQuery({ queryKey: ["doctors", "all"], queryFn: () => fetchDoctors() });
  const directoryQuery = useQuery({
    queryKey: ["doctor-directory", "home"],
    queryFn: () => fetchDoctorDirectory({ sort: "soonest" }),
    retry: 0,
  });
  const upcomingQuery = useQuery({
    queryKey: ["visits", "home-upcoming"],
    queryFn: () => listVisits(1, 0, { upcoming: true }),
    enabled: Boolean(account),
  });
  const liveQuery = useQuery({
    queryKey: ["clinic-live-status"],
    queryFn: fetchClinicLiveStatus,
    refetchInterval: 15_000,
    retry: 0,
  });

  const nextVisit = upcomingQuery.data?.items[0] ?? null;
  const workingToday = (liveQuery.data ?? []).filter((d) => d.is_working_today);

  const directoryById = useMemo(() => {
    const map = new Map<string, DoctorDirectoryItem>();
    for (const item of directoryQuery.data ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [directoryQuery.data]);

  const filteredDoctors = useMemo(() => {
    const list = doctorsQuery.data ?? [];
    const term = doctorQuery.trim().toLowerCase();
    if (!term) return list;
    return list.filter((doc) => {
      const enriched = directoryById.get(doc.id);
      const haystack = [doc.full_name, doc.title, doc.specialty.name, enriched?.bio]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [doctorsQuery.data, doctorQuery, directoryById]);

  return (
    <SiteFrame
      account={account}
      page="home"
      heroMode="home"
      title={CLINIC_INFO.headline}
      subtitle={CLINIC_INFO.intro}
      heroActions={
        <>
          <a className="button button--light" href={siteHref("booking")}>
            Đặt lịch khám
            <ArrowRightIcon className="button__icon" />
          </a>
          <a className="button button--on-dark" href={siteHref("lookup")}>
            Tra cứu phiếu khám
          </a>
        </>
      }
      heroExtra={
        <div className="hero-search-card">
          <form
            className="hero-search-form"
            onSubmit={(event) => {
              event.preventDefault();
              goTo(siteHref("doctors", { q: heroSearch.trim() || undefined }));
            }}
          >
            <label className="sr-only" htmlFor="hero-symptom-search">
              Tìm theo triệu chứng, chuyên khoa hoặc tên bác sĩ
            </label>
            <input
              id="hero-symptom-search"
              type="search"
              placeholder="Gõ triệu chứng (sốt, đau ngực, viêm xoang…), chuyên khoa hoặc tên bác sĩ"
              value={heroSearch}
              onChange={(event) => {
                setHeroSearch(event.target.value);
              }}
            />
            <button type="submit" className="button button--primary">
              Tìm bác sĩ
            </button>
          </form>

          <div className="hero-symptoms" aria-label="Triệu chứng phổ biến">
            <span className="hero-symptoms__label">Triệu chứng thường gặp:</span>
            {SYMPTOM_SHORTCUTS.map((chip) => (
              <a
                key={chip.label}
                className="symptom-chip"
                href={siteHref("doctors", { q: chip.query })}
              >
                {chip.label}
              </a>
            ))}
          </div>

          <ul className="hero-trust-strip" aria-label="Cam kết dịch vụ">
            <li>
              <CheckCircleIcon /> Miễn phí đặt lịch 24/7
            </li>
            <li>
              <CheckCircleIcon /> Giữ chỗ trực tiếp 5 phút
            </li>
            <li>
              <CheckCircleIcon /> Giá khám công khai · Hỗ trợ BHYT
            </li>
            <li>
              <CheckCircleIcon /> Phiếu khám QR check-in nhanh
            </li>
          </ul>
        </div>
      }
    >
      <main className="container home">
        {nextVisit ? (
          <section className="panel upcoming-highlight" aria-label="Lịch khám sắp tới">
            <div className="upcoming-highlight__content">
              <span className="panel__icon" aria-hidden="true">
                <CalendarCheckIcon />
              </span>
              <div>
                <p className="upcoming-highlight__label">Lịch khám sắp tới của bạn</p>
                <p className="upcoming-highlight__title">
                  {formatDateTime(nextVisit.starts_at)} · {doctorLabel(nextVisit.doctor)}
                </p>
                <p className="upcoming-highlight__meta">
                  {nextVisit.doctor.specialty_name}
                  {nextVisit.doctor.room ? ` · ${nextVisit.doctor.room}` : ""}
                  {nextVisit.booking_code ? ` · Mã lịch: ${nextVisit.booking_code}` : ""}
                  {nextVisit.queue_number ? ` · STT #${nextVisit.queue_number}` : ""}
                </p>
              </div>
            </div>
            <a className="button button--primary button--sm" href={siteHref("visits")}>
              Mở phiếu khám & Quản lý
              <ArrowRightIcon className="button__icon" />
            </a>
          </section>
        ) : null}

        {workingToday.length > 0 ? (
          <section className="panel live-board" aria-labelledby="live-board-heading">
            <div className="panel__header panel__header--wrap">
              <div className="panel__title">
                <span className="live-dot" aria-hidden="true" />
                <div>
                  <h2 id="live-board-heading">Tình trạng phòng khám trực tiếp hôm nay</h2>
                  <p className="panel__subtitle">
                    Cập nhật theo thời gian thực · Chọn phòng còn chỗ để đặt ngay
                  </p>
                </div>
              </div>
              <a className="button button--ghost button--sm" href={siteHref("doctors")}>
                Xem toàn bộ lịch bác sĩ
              </a>
            </div>
            <ul className="live-grid">
              {workingToday.map((item) => (
                <li key={item.doctor_id} className="live-card">
                  <div className="live-card__top">
                    <span className="live-card__room">{item.room ?? "Phòng khám"}</span>
                    <span
                      className={`badge ${
                        item.available_slots_today > 0 ? "badge--checked_in" : "badge--cancelled"
                      }`}
                    >
                      {item.available_slots_today > 0
                        ? `Còn ${item.available_slots_today}/${item.total_slots_today} giờ`
                        : "Hết chỗ hôm nay"}
                    </span>
                  </div>
                  <p className="live-card__doctor">
                    <a href={doctorDetailHref(item.doctor_id)}>
                      {doctorLabel({ title: item.title, full_name: item.full_name })}
                    </a>
                  </p>
                  <p className="live-card__spec">{item.specialty_name}</p>
                  <div className="live-card__metrics">
                    <span>
                      Đang khám:{" "}
                      <strong>
                        {item.current_queue_number ? `STT #${item.current_queue_number}` : "Trống"}
                      </strong>
                    </span>
                    <span>
                      Đang chờ: <strong>{item.waiting_count} người</strong>
                    </span>
                    <span>
                      Chờ dự kiến: <strong>~{item.estimated_wait_minutes} phút</strong>
                    </span>
                  </div>
                  {item.available_slots_today > 0 ? (
                    <a
                      className="button button--primary button--sm"
                      href={siteHref("booking", {
                        specialty: item.specialty_id,
                        doctor: item.doctor_id,
                      })}
                    >
                      Chọn khung giờ
                    </a>
                  ) : (
                    <a
                      className="button button--ghost button--sm"
                      href={doctorDetailHref(item.doctor_id)}
                    >
                      Xem lịch ngày khác
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="panel" aria-labelledby="doctors-heading">
          <div className="panel__header panel__header--wrap">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <UserIcon />
              </span>
              <div>
                <h2 id="doctors-heading">Đội ngũ bác sĩ</h2>
                <p className="panel__subtitle">
                  Xem lịch trống, giá khám và chọn khung giờ trực tiếp ngay trên thẻ
                </p>
              </div>
            </div>
            <div className="panel__header-tools">
              <label className="search-inline">
                <span className="sr-only">Tìm bác sĩ hoặc chuyên khoa</span>
                <input
                  type="search"
                  placeholder="Tìm tên bác sĩ, chuyên khoa…"
                  value={doctorQuery}
                  onChange={(event) => {
                    setDoctorQuery(event.target.value);
                  }}
                />
              </label>
              <a className="button button--ghost button--sm" href={siteHref("doctors")}>
                Lọc nâng cao
              </a>
            </div>
          </div>

          <DoctorRoster
            doctors={filteredDoctors}
            directoryById={directoryById}
            isLoading={doctorsQuery.isPending}
            error={doctorsQuery.error}
            onRetry={() => {
              void doctorsQuery.refetch();
            }}
          />
        </section>

        <div className="home__columns">
          <section className="panel" aria-labelledby="specialties-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <StethoscopeIcon />
                </span>
                <div>
                  <h2 id="specialties-heading">Chuyên khoa</h2>
                  <p className="panel__subtitle">Chọn chuyên khoa theo triệu chứng của bạn</p>
                </div>
              </div>
            </div>
            {specialtiesQuery.isPending ? (
              <p className="loading" role="status">
                Đang tải chuyên khoa…
              </p>
            ) : specialtiesQuery.error ? (
              <ErrorBanner
                message={describeError(specialtiesQuery.error).message}
                onRetry={() => {
                  void specialtiesQuery.refetch();
                }}
              />
            ) : (
              <ul className="specialty-grid" aria-labelledby="specialties-heading">
                {specialtiesQuery.data.map((specialty) => (
                  <li key={specialty.id}>
                    <a
                      className="specialty-tile specialty-tile--link"
                      href={siteHref("doctors", { specialty: specialty.id })}
                    >
                      <span className="specialty-tile__icon" aria-hidden="true">
                        <SpecialtyIcon code={specialty.code} />
                      </span>
                      <span className="specialty-tile__text">
                        <span className="specialty-tile__name">{specialty.name}</span>
                        {specialty.description ? (
                          <span className="specialty-tile__desc">{specialty.description}</span>
                        ) : null}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel booking-intro" aria-labelledby="steps-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <ClipboardListIcon />
                </span>
                <div>
                  <h2 id="steps-heading">Đặt lịch khám trong 3 bước</h2>
                  <p className="panel__subtitle">Nhanh gọn trên cả điện thoại và máy tính</p>
                </div>
              </div>
            </div>
            <ol className="steps">
              {BOOKING_STEPS.map((step, index) => (
                <li key={step.title} className="steps__item">
                  <span className="steps__number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <p className="steps__title">{step.title}</p>
                    <p className="steps__detail">{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            <a className="button button--primary" href={siteHref("booking")}>
              Đặt lịch khám
              <ArrowRightIcon className="button__icon" />
            </a>
          </section>
        </div>

        <ul className="info-cards" aria-label="Thông tin phòng khám">
          <li className="info-card">
            <span className="info-card__icon" aria-hidden="true">
              <MapPinIcon />
            </span>
            <div>
              <p className="info-card__label">Địa chỉ</p>
              <p className="info-card__value">{CLINIC_INFO.address}</p>
            </div>
          </li>
          <li className="info-card">
            <span className="info-card__icon" aria-hidden="true">
              <PhoneIcon />
            </span>
            <div>
              <p className="info-card__label">Hotline</p>
              <p className="info-card__value">
                <a href={hotlineHref()}>{CLINIC_INFO.hotline}</a>
              </p>
            </div>
          </li>
          <li className="info-card">
            <span className="info-card__icon" aria-hidden="true">
              <ClockIcon />
            </span>
            <div>
              <p className="info-card__label">Giờ mở cửa</p>
              {CLINIC_INFO.openingHours.map((entry) => (
                <p key={entry.days} className="info-card__value">
                  {entry.days}: <strong>{entry.hours}</strong>
                </p>
              ))}
              <p className="info-card__note">{CLINIC_INFO.hoursNote}</p>
            </div>
          </li>
        </ul>

        <ClinicFaq />
      </main>
    </SiteFrame>
  );
}

interface DoctorRosterProps {
  doctors: Doctor[] | undefined;
  directoryById: Map<string, DoctorDirectoryItem>;
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
}

function DoctorRoster({
  doctors,
  directoryById,
  isLoading,
  error,
  onRetry,
}: DoctorRosterProps): ReactNode {
  if (isLoading) {
    return <CardSkeletonList count={3} />;
  }
  if (error) {
    return <ErrorBanner message={describeError(error).message} onRetry={onRetry} />;
  }
  if (!doctors || doctors.length === 0) {
    return <p className="empty__hint">Chưa có bác sĩ phù hợp đang nhận lịch khám.</p>;
  }

  const hasDirectoryCards = doctors.some((doc) => directoryById.has(doc.id));
  if (hasDirectoryCards) {
    return (
      <ul className="doctor-directory-list" aria-labelledby="doctors-heading">
        {doctors.map((doctor) => {
          const item = directoryById.get(doctor.id);
          return (
            <li key={doctor.id}>
              {item ? (
                <DoctorDirectoryCard doctor={item} />
              ) : (
                <FallbackDoctorTile doctor={doctor} />
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <ul className="doctor-grid" aria-labelledby="doctors-heading">
      {doctors.map((doctor) => (
        <li key={doctor.id} className="doctor-tile">
          <FallbackDoctorTile doctor={doctor} />
        </li>
      ))}
    </ul>
  );
}

function FallbackDoctorTile({ doctor }: { doctor: Doctor }): ReactNode {
  return (
    <div className="doctor-tile__inner">
      <DoctorAvatar
        fullName={doctor.full_name}
        avatarUrl={doctor.avatar_url}
        specialtyName={doctor.specialty.name}
        size="md"
      />
      <div className="doctor-tile__body">
        <p className="doctor-tile__name">
          <a href={doctorDetailHref(doctor.id)}>{doctorLabel(doctor)}</a>
        </p>
        <p className="doctor-tile__meta">{doctor.specialty.name}</p>
        <p className="doctor-tile__meta">
          {doctor.room ? `${doctor.room} · ` : ""}
          {doctor.slot_minutes} phút mỗi lượt
          {doctor.consultation_fee ? ` · ${formatMoney(doctor.consultation_fee)}` : ""}
        </p>
      </div>
      <a
        className="button button--ghost button--sm"
        href={siteHref("booking", { specialty: doctor.specialty.id, doctor: doctor.id })}
      >
        Đặt lịch
      </a>
    </div>
  );
}
