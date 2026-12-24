import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDoctors, fetchSpecialties, listVisits } from "../../api/clinic";
import { describeError } from "../../api/client";
import { fetchClinicLiveStatus } from "../../api/live";
import { ErrorBanner } from "../../components/Banners";
import {
  ArrowRightIcon,
  CalendarCheckIcon,
  ClipboardListIcon,
  ClockIcon,
  MapPinIcon,
  PhoneIcon,
  StethoscopeIcon,
  UserIcon,
} from "../../components/Icons";
import { SpecialtyIcon } from "../../components/SpecialtyIcon";
import { CLINIC_INFO, hotlineHref } from "../../clinicInfo";
import { doctorLabel } from "../../labels";
import { formatDateTime } from "../../time";
import type { Account, Doctor } from "../../types";
import { siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

const BOOKING_STEPS = [
  {
    title: "Chọn chuyên khoa và bác sĩ",
    detail: "Xem phòng khám và thời gian mỗi lượt khám của từng bác sĩ.",
  },
  {
    title: "Chọn ngày và giờ còn trống",
    detail: "Chỉ hiện những giờ bác sĩ còn nhận, theo giờ Việt Nam.",
  },
  {
    title: "Nhận mã lịch khám",
    detail: "Đọc mã cho lễ tân khi đến. Không đến được thì huỷ lịch trên trang, càng sớm càng tốt.",
  },
];

/** The first page anyone sees: the clinic, its specialties and doctors, and how to book. */
export function HomePage({ account }: { account?: Account }): ReactNode {
  const [doctorQuery, setDoctorQuery] = useState("");
  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const doctorsQuery = useQuery({ queryKey: ["doctors", "all"], queryFn: () => fetchDoctors() });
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

  const filteredDoctors = useMemo(() => {
    const list = doctorsQuery.data ?? [];
    const term = doctorQuery.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (doc) =>
        doc.full_name.toLowerCase().includes(term) ||
        doc.specialty.name.toLowerCase().includes(term),
    );
  }, [doctorsQuery.data, doctorQuery]);

  return (
    <SiteFrame
      account={account}
      page="home"
      title={CLINIC_INFO.headline}
      subtitle={CLINIC_INFO.intro}
      heroActions={
        <a className="button button--light" href={siteHref("booking")}>
          Đặt lịch khám
          <ArrowRightIcon className="button__icon" />
        </a>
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
                </p>
              </div>
            </div>
            <a className="button button--ghost button--sm" href={siteHref("visits")}>
              Quản lý lịch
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
                    {doctorLabel({ title: item.title, full_name: item.full_name })}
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
                      className="button button--ghost button--sm"
                      href={siteHref("booking", {
                        specialty: item.specialty_id,
                        doctor: item.doctor_id,
                      })}
                    >
                      Chọn khung giờ
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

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

        <div className="home__columns">
          <section className="panel" aria-labelledby="specialties-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <StethoscopeIcon />
                </span>
                <div>
                  <h2 id="specialties-heading">Chuyên khoa</h2>
                  <p className="panel__subtitle">Các chuyên khoa đang nhận lịch khám</p>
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
                      href={siteHref("booking", { specialty: specialty.id })}
                    >
                      <span className="specialty-tile__icon" aria-hidden="true">
                        <SpecialtyIcon code={specialty.code} />
                      </span>
                      <span>{specialty.name}</span>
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
                  <p className="panel__subtitle">Đăng nhập hoặc tạo tài khoản để đặt lịch</p>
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

        <section className="panel" aria-labelledby="doctors-heading">
          <div className="panel__header panel__header--wrap">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <UserIcon />
              </span>
              <div>
                <h2 id="doctors-heading">Đội ngũ bác sĩ</h2>
                <p className="panel__subtitle">Bác sĩ đang nhận lịch khám và phòng khám của họ</p>
              </div>
            </div>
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
          </div>
          <DoctorRoster
            doctors={filteredDoctors}
            isLoading={doctorsQuery.isPending}
            error={doctorsQuery.error}
            onRetry={() => {
              void doctorsQuery.refetch();
            }}
          />
        </section>
      </main>
    </SiteFrame>
  );
}

interface DoctorRosterProps {
  doctors: Doctor[] | undefined;
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
}

function DoctorRoster({ doctors, isLoading, error, onRetry }: DoctorRosterProps): ReactNode {
  if (isLoading) {
    return (
      <p className="loading" role="status">
        Đang tải danh sách bác sĩ…
      </p>
    );
  }
  if (error) {
    return <ErrorBanner message={describeError(error).message} onRetry={onRetry} />;
  }
  if (!doctors || doctors.length === 0) {
    return <p className="empty__hint">Chưa có bác sĩ nhận lịch khám.</p>;
  }
  return (
    <ul className="doctor-grid" aria-labelledby="doctors-heading">
      {doctors.map((doctor) => (
        <li key={doctor.id} className="doctor-tile">
          <span className="doctor-tile__avatar" aria-hidden="true">
            <StethoscopeIcon />
          </span>
          <div className="doctor-tile__body">
            <p className="doctor-tile__name">{doctorLabel(doctor)}</p>
            <p className="doctor-tile__meta">{doctor.specialty.name}</p>
            <p className="doctor-tile__meta">
              {doctor.room ? `${doctor.room} · ` : ""}
              {doctor.slot_minutes} phút mỗi lượt
            </p>
          </div>
          <a
            className="button button--ghost button--sm"
            href={siteHref("booking", { specialty: doctor.specialty.id, doctor: doctor.id })}
          >
            Đặt lịch
          </a>
        </li>
      ))}
    </ul>
  );
}
