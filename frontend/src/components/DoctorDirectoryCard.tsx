import type { ReactNode } from "react";
import { doctorLabel, formatMoney } from "../labels";
import { doctorDetailHref, siteHref } from "../pages/site/routes";
import { formatDate, formatTime, todayInBookingZone } from "../time";
import type { DoctorDirectoryItem } from "../types";
import { DoctorAvatar } from "./DoctorAvatar";
import { ArrowRightIcon, CalendarIcon, ClockIcon, MapPinIcon } from "./Icons";

interface DoctorDirectoryCardProps {
  doctor: DoctorDirectoryItem;
  /** Optional click handler when user picks a slot directly inside BookingPage. */
  onPickSlot?: (doctor: DoctorDirectoryItem, date: string, startsAt: string) => void;
  /** Optional click handler when user selects the doctor without picking a specific slot. */
  onSelectDoctor?: (doctor: DoctorDirectoryItem) => void;
  selected?: boolean;
}

function dayHeadline(isoDate: string | null): string {
  if (!isoDate) return "Chưa có lịch trống 14 ngày tới";
  const today = todayInBookingZone();
  if (isoDate === today) return `Hôm nay (${formatDate(`${isoDate}T00:00:00+07:00`)})`;
  return formatDate(`${isoDate}T00:00:00+07:00`);
}

/** BookingCare + Zocdoc style 2-column doctor card: trust profile on the left, live clickable
 * time slots + transparent fee & insurance on the right. */
export function DoctorDirectoryCard({
  doctor,
  onPickSlot,
  onSelectDoctor,
  selected = false,
}: DoctorDirectoryCardProps): ReactNode {
  const slotsDate =
    doctor.upcoming_slots[0]?.starts_at.slice(0, 10) ?? doctor.next_available_date ?? null;

  return (
    <article
      className={`doc-dir-card${selected ? " doc-dir-card--selected" : ""}`}
      aria-label={doctorLabel(doctor)}
    >
      <div className="doc-dir-card__profile">
        <div className="doc-dir-card__head">
          <DoctorAvatar
            fullName={doctor.full_name}
            avatarUrl={doctor.avatar_url}
            specialtyName={doctor.specialty.name}
            size="lg"
          />
          <div className="doc-dir-card__identity">
            <a className="doc-dir-card__name" href={doctorDetailHref(doctor.id)}>
              {doctorLabel(doctor)}
            </a>
            <p className="doc-dir-card__spec">
              {doctor.specialty.name}
              {doctor.experience_years ? ` · ${doctor.experience_years} năm kinh nghiệm` : ""}
            </p>
            <div className="doc-dir-card__badges">
              {doctor.avg_rating !== null ? (
                <span className="trust-pill trust-pill--star">
                  ★ {doctor.avg_rating.toFixed(1)} ({doctor.review_count})
                </span>
              ) : (
                <span className="trust-pill trust-pill--muted">Bác sĩ chuyên khoa</span>
              )}
              {doctor.accepts_insurance ? (
                <span className="trust-pill trust-pill--insurance">Hỗ trợ BHYT</span>
              ) : null}
              {doctor.room ? (
                <span className="trust-pill trust-pill--room">
                  <MapPinIcon /> {doctor.room}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {doctor.bio ? <p className="doc-dir-card__bio">{doctor.bio}</p> : null}

        {doctor.top_tags.length > 0 ? (
          <div className="doc-dir-card__tags" aria-label="Đánh giá nổi bật">
            {doctor.top_tags.map((tag) => (
              <span key={tag} className="review-chip">
                {tag}
              </span>
            ))}
          </div>
        ) : null}

        <div className="doc-dir-card__links">
          <a className="doc-dir-card__detail-link" href={doctorDetailHref(doctor.id)}>
            Xem hồ sơ & đánh giá
            <ArrowRightIcon />
          </a>
          {onSelectDoctor ? (
            <button
              type="button"
              className="button button--ghost button--sm"
              aria-pressed={selected}
              onClick={() => {
                onSelectDoctor(doctor);
              }}
            >
              {selected ? "Đang chọn bác sĩ này" : `Chọn ${doctorLabel(doctor)}`}
            </button>
          ) : null}
        </div>
      </div>

      <div className="doc-dir-card__schedule">
        <div className="doc-dir-card__sched-head">
          <span className="doc-dir-card__sched-day">
            <CalendarIcon />
            <strong>{dayHeadline(slotsDate)}</strong>
          </span>
          <span className="doc-dir-card__duration">
            <ClockIcon /> {doctor.slot_minutes} phút/lượt
          </span>
        </div>

        {doctor.upcoming_slots.length > 0 && slotsDate ? (
          <>
            <div className="doc-dir-card__slots">
              {doctor.upcoming_slots.map((slot) =>
                onPickSlot ? (
                  <button
                    key={slot.starts_at}
                    type="button"
                    className="inline-slot-pill"
                    onClick={() => {
                      onPickSlot(doctor, slotsDate, slot.starts_at);
                    }}
                  >
                    {formatTime(slot.starts_at)}
                  </button>
                ) : (
                  <a
                    key={slot.starts_at}
                    className="inline-slot-pill"
                    href={siteHref("booking", {
                      specialty: doctor.specialty.id,
                      doctor: doctor.id,
                      date: slotsDate,
                      slot: slot.starts_at,
                    })}
                  >
                    {formatTime(slot.starts_at)}
                  </a>
                ),
              )}
            </div>
            <p className="doc-dir-card__hint">Chọn khung giờ để đặt ngay · Miễn phí đặt lịch</p>
          </>
        ) : (
          <div className="doc-dir-card__empty">
            <p>Hiện chưa có khung giờ trống gần nhất.</p>
            <a className="button button--ghost button--sm" href={doctorDetailHref(doctor.id)}>
              Xem lịch hoặc đăng ký báo trống
            </a>
          </div>
        )}

        <div className="doc-dir-card__fee-row">
          <div>
            <span className="doc-dir-card__fee-label">Giá khám</span>
            <strong className="doc-dir-card__fee-val">
              {formatMoney(doctor.consultation_fee)}
            </strong>
          </div>
          {doctor.next_available_slot && slotsDate ? (
            onPickSlot ? (
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={() => {
                  onPickSlot(doctor, slotsDate, doctor.next_available_slot!);
                }}
              >
                Đặt sớm nhất · {formatTime(doctor.next_available_slot)}
              </button>
            ) : (
              <a
                className="button button--primary button--sm"
                href={siteHref("booking", {
                  specialty: doctor.specialty.id,
                  doctor: doctor.id,
                  date: slotsDate,
                  slot: doctor.next_available_slot,
                })}
              >
                Đặt sớm nhất · {formatTime(doctor.next_available_slot)}
              </a>
            )
          ) : null}
        </div>
      </div>
    </article>
  );
}
