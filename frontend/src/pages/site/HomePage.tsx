import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDoctors, fetchSpecialties } from "../../api/clinic";
import { describeError } from "../../api/client";
import { ErrorBanner } from "../../components/Banners";
import {
  ArrowRightIcon,
  ClockIcon,
  MapPinIcon,
  PhoneIcon,
  StethoscopeIcon,
} from "../../components/Icons";
import { SpecialtyIcon } from "../../components/SpecialtyIcon";
import { CLINIC_INFO, hotlineHref } from "../../clinicInfo";
import { doctorLabel } from "../../labels";
import type { Account, Doctor, Specialty } from "../../types";
import { bookingHref, siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

const BOOKING_STEPS = ["Chọn ngày", "Chọn bác sĩ và giờ", "Nhận mã lịch khám"];

/** The first page anyone sees: the clinic, its specialties with their doctors, and how to book. */
export function HomePage({ account }: { account?: Account }): ReactNode {
  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const doctorsQuery = useQuery({ queryKey: ["doctors", "all"], queryFn: () => fetchDoctors() });
  const error = specialtiesQuery.error ?? doctorsQuery.error;

  return (
    <SiteFrame
      account={account}
      page="home"
      title={CLINIC_INFO.headline}
      subtitle={CLINIC_INFO.intro}
      heroActions={
        <>
          <a className="button button--light" href={siteHref("booking")}>
            Đặt lịch khám
            <ArrowRightIcon className="button__icon" />
          </a>
          <ol className="hero-steps" aria-label="Đặt lịch trong 3 bước">
            {BOOKING_STEPS.map((step, index) => (
              <li key={step} className="hero-steps__item">
                <span className="hero-steps__number" aria-hidden="true">
                  {index + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </>
      }
    >
      <main className="container home">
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
            </div>
          </li>
        </ul>

        <section className="panel" aria-labelledby="teams-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <StethoscopeIcon />
              </span>
              <div>
                <h2 id="teams-heading">Chuyên khoa và bác sĩ</h2>
                <p className="panel__subtitle">Chọn một chuyên khoa để xem giờ còn trống</p>
              </div>
            </div>
          </div>
          {error ? (
            <ErrorBanner
              message={describeError(error).message}
              onRetry={() => {
                if (specialtiesQuery.error) void specialtiesQuery.refetch();
                if (doctorsQuery.error) void doctorsQuery.refetch();
              }}
            />
          ) : specialtiesQuery.data && doctorsQuery.data ? (
            <SpecialtyTeams specialties={specialtiesQuery.data} doctors={doctorsQuery.data} />
          ) : (
            <p className="loading" role="status">
              Đang tải chuyên khoa và bác sĩ…
            </p>
          )}
        </section>
      </main>
    </SiteFrame>
  );
}

/** One card per specialty with its doctors, each opening the booking page on that specialty.
 * Specialties with doctors come first; the others say they have none yet. */
function SpecialtyTeams({
  specialties,
  doctors,
}: {
  specialties: Specialty[];
  doctors: Doctor[];
}): ReactNode {
  if (specialties.length === 0) {
    return <p className="empty__hint">Phòng khám chưa mở chuyên khoa nào.</p>;
  }
  const teams = specialties
    .map((specialty) => ({
      specialty,
      doctors: doctors.filter((doctor) => doctor.specialty.id === specialty.id),
    }))
    .sort((a, b) => Number(b.doctors.length > 0) - Number(a.doctors.length > 0));

  return (
    <ul className="specialty-cards" aria-labelledby="teams-heading">
      {teams.map(({ specialty, doctors: team }) => (
        <li
          key={specialty.id}
          className={team.length > 0 ? "specialty-card" : "specialty-card specialty-card--empty"}
        >
          <a className="specialty-card__link" href={bookingHref(specialty.id)}>
            <span className="specialty-tile__icon" aria-hidden="true">
              <SpecialtyIcon code={specialty.code} />
            </span>
            {specialty.name}
          </a>
          {team.length > 0 ? (
            <ul className="specialty-card__doctors" aria-label={`Bác sĩ ${specialty.name}`}>
              {team.map((doctor) => (
                <li key={doctor.id}>{doctorLabel(doctor)}</li>
              ))}
            </ul>
          ) : (
            <p className="specialty-card__none">Chưa có bác sĩ</p>
          )}
        </li>
      ))}
    </ul>
  );
}
