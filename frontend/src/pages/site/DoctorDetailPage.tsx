import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeError } from "../../api/client";
import { fetchDoctorSlotMap, getBookingHolderToken } from "../../api/live";
import { fetchDoctorDetail, joinWaitlist } from "../../api/patientExperience";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { DateAvailabilityStrip } from "../../components/DateAvailabilityStrip";
import { DoctorAvatar } from "../../components/DoctorAvatar";
import { CalendarIcon, CheckCircleIcon, ClockIcon, MapPinIcon } from "../../components/Icons";
import { CardSkeletonList } from "../../components/Skeleton";
import { SlotMap } from "../../components/SlotMap";
import { goTo } from "../../hashRoute";
import { doctorLabel, formatMoney, WEEKDAY_LABELS } from "../../labels";
import { formatDate, todayInBookingZone } from "../../time";
import type { Account, WaitlistPeriod } from "../../types";
import { siteHref } from "./routes";
import { SiteFrame } from "./SiteFrame";

interface DoctorDetailPageProps {
  doctorId: string;
  account?: Account;
}

/** Public doctor profile page: full credentials, experience, fees, BHYT, verified patient reviews,
 * interactive cinema-style slot map, and cancellation waitlist signup. */
export function DoctorDetailPage({ doctorId, account }: DoctorDetailPageProps): ReactNode {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => todayInBookingZone());
  const [holderToken] = useState(() => getBookingHolderToken());
  const [waitPeriod, setWaitPeriod] = useState<WaitlistPeriod>("any");
  const [waitNotice, setWaitNotice] = useState<string | null>(null);
  const [waitError, setWaitError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ["doctor-detail", doctorId],
    queryFn: () => fetchDoctorDetail(doctorId),
  });

  const slotMapQuery = useQuery({
    queryKey: ["doctor-slot-map", doctorId, date, holderToken],
    queryFn: () => fetchDoctorSlotMap(doctorId, date, holderToken),
    enabled: Boolean(detailQuery.data),
    refetchInterval: 15_000,
  });

  const waitlistMutation = useMutation({
    mutationFn: () =>
      joinWaitlist({
        doctor_id: doctorId,
        desired_date: date,
        period: waitPeriod,
      }),
    onSuccess: () => {
      setWaitError(null);
      setWaitNotice(
        `Đã đăng ký nhận thông báo nếu có lịch trống ngày ${formatDate(`${date}T00:00:00+07:00`)}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["waitlist"] });
    },
    onError: (err: unknown) => {
      setWaitNotice(null);
      setWaitError(describeError(err).message);
    },
  });

  const detail = detailQuery.data;
  const doctor = detail?.doctor;
  const reviews = detail?.reviews;

  const hasAvailableOnSelectedDay = (slotMapQuery.data ?? []).some(
    (entry) => entry.state === "available" || (entry.state === "held" && entry.held_by_me),
  );

  return (
    <SiteFrame
      account={account}
      page="doctor-detail"
      title={doctor ? doctorLabel(doctor) : "Hồ sơ bác sĩ"}
      subtitle={
        doctor
          ? `${doctor.specialty.name}${doctor.room ? ` · ${doctor.room}` : ""} · ${formatMoney(doctor.consultation_fee)} / lượt`
          : "Thông tin chuyên môn, bảng giá, đánh giá xác thực và lịch khám trực tiếp"
      }
      heroActions={
        <a className="button button--ghost button--sm" href={siteHref("doctors")}>
          ← Danh sách bác sĩ
        </a>
      }
    >
      <main className="container">
        {detailQuery.isPending ? (
          <CardSkeletonList count={2} />
        ) : detailQuery.error || !doctor || !reviews ? (
          <ErrorBanner
            message={
              detailQuery.error
                ? describeError(detailQuery.error).message
                : "Không tìm thấy thông tin bác sĩ."
            }
            onRetry={() => {
              void detailQuery.refetch();
            }}
          />
        ) : (
          <div className="doctor-detail-layout">
            <div className="doctor-detail-main">
              <section className="panel doctor-hero-card">
                <div className="doctor-hero-card__top">
                  <DoctorAvatar
                    fullName={doctor.full_name}
                    avatarUrl={doctor.avatar_url}
                    specialtyName={doctor.specialty.name}
                    size="lg"
                  />
                  <div>
                    <h2 className="doctor-hero-card__name">{doctorLabel(doctor)}</h2>
                    <p className="doctor-hero-card__spec">{doctor.specialty.name}</p>
                    <div className="doc-dir-card__badges">
                      {doctor.avg_rating !== null ? (
                        <span className="trust-pill trust-pill--star">
                          ★ {doctor.avg_rating.toFixed(1)} ({doctor.review_count} đánh giá xác thực)
                        </span>
                      ) : (
                        <span className="trust-pill trust-pill--muted">Chưa có đánh giá</span>
                      )}
                      {doctor.experience_years ? (
                        <span className="trust-pill trust-pill--room">
                          {doctor.experience_years} năm kinh nghiệm
                        </span>
                      ) : null}
                      {doctor.accepts_insurance ? (
                        <span className="trust-pill trust-pill--insurance">Hỗ trợ BHYT</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {doctor.bio ? (
                  <div className="doctor-hero-card__bio">
                    <h3>Giới thiệu & Thế mạnh chuyên môn</h3>
                    <p>{doctor.bio}</p>
                  </div>
                ) : null}

                <dl className="doctor-facts-grid">
                  <div>
                    <dt>
                      <MapPinIcon /> Phòng khám
                    </dt>
                    <dd>{doctor.room ?? "Phân phòng khi check-in"}</dd>
                  </div>
                  <div>
                    <dt>
                      <ClockIcon /> Thời lượng mỗi lượt
                    </dt>
                    <dd>{doctor.slot_minutes} phút</dd>
                  </div>
                  <div>
                    <dt>Giá khám dịch vụ</dt>
                    <dd>
                      <strong>{formatMoney(doctor.consultation_fee)}</strong>
                    </dd>
                  </div>
                  <div>
                    <dt>Ngôn ngữ</dt>
                    <dd>{doctor.languages ?? "Tiếng Việt"}</dd>
                  </div>
                </dl>

                {doctor.working_hours.length > 0 ? (
                  <div className="doctor-hours-box">
                    <h3>
                      <CalendarIcon /> Lịch làm việc cố định trong tuần
                    </h3>
                    <ul className="doctor-hours-list">
                      {WEEKDAY_LABELS.map((label, weekday) => {
                        const blocks = doctor.working_hours.filter((b) => b.weekday === weekday);
                        if (blocks.length === 0) return null;
                        return (
                          <li key={label}>
                            <strong>{label}:</strong>{" "}
                            {blocks.map((b) => `${b.start}–${b.end}`).join(", ")}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </section>

              <section className="panel reviews-section" aria-labelledby="reviews-heading">
                <div className="panel__header">
                  <div>
                    <h2 id="reviews-heading">Đánh giá xác thực từ người đã khám</h2>
                    <p className="panel__subtitle">
                      Chỉ bệnh nhân đã hoàn tất lượt khám mới có thể gửi đánh giá
                    </p>
                  </div>
                </div>

                {reviews.review_count === 0 ? (
                  <p className="empty__hint">
                    Bác sĩ chưa có đánh giá nào. Hãy là người đầu tiên chia sẻ trải nghiệm sau khi
                    khám!
                  </p>
                ) : (
                  <>
                    <div className="reviews-summary-box">
                      <div className="reviews-score">
                        <strong className="reviews-score__num">
                          {reviews.avg_rating?.toFixed(1)}
                        </strong>
                        <span className="reviews-score__stars">★★★★★</span>
                        <span className="reviews-score__count">
                          {reviews.review_count} đánh giá xác thực
                        </span>
                      </div>

                      <div className="reviews-bars">
                        {[5, 4, 3, 2, 1].map((star) => {
                          const count = reviews.rating_breakdown[String(star)] ?? 0;
                          const pct =
                            reviews.review_count > 0
                              ? Math.round((count / reviews.review_count) * 100)
                              : 0;
                          return (
                            <div key={star} className="reviews-bar-row">
                              <span>{star} ★</span>
                              <div className="reviews-bar-track">
                                <div className="reviews-bar-fill" style={{ width: `${pct}%` }} />
                              </div>
                              <span className="reviews-bar-count">{count}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {reviews.tag_counts.length > 0 ? (
                      <div className="reviews-top-tags">
                        {reviews.tag_counts.map((item) => (
                          <span key={item.tag} className="review-chip">
                            <CheckCircleIcon /> {item.tag} ({item.count})
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <ul className="reviews-list">
                      {reviews.items.map((rev) => (
                        <li key={rev.id} className="review-item">
                          <div className="review-item__head">
                            <strong>{rev.reviewer_name}</strong>
                            <span className="review-item__stars" aria-label={`${rev.rating} sao`}>
                              {"★".repeat(rev.rating)}
                              {"☆".repeat(5 - rev.rating)}
                            </span>
                            <span className="review-item__date">{formatDate(rev.created_at)}</span>
                          </div>
                          {rev.tags.length > 0 ? (
                            <div className="review-item__tags">
                              {rev.tags.map((t) => (
                                <span key={t} className="review-chip review-chip--sm">
                                  {t}
                                </span>
                              ))}
                            </div>
                          ) : null}
                          {rev.comment ? (
                            <p className="review-item__comment">{rev.comment}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </div>

            <aside className="doctor-detail-sidebar">
              <section className="panel sticky-booking-box" aria-labelledby="quick-book-heading">
                <div className="panel__header">
                  <div>
                    <h2 id="quick-book-heading">Chọn giờ khám</h2>
                    <p className="panel__subtitle">
                      Giá khám: <strong>{formatMoney(doctor.consultation_fee)}</strong> · Miễn phí
                      đặt lịch
                    </p>
                  </div>
                </div>

                {doctor.next_available_date && doctor.next_available_date !== date ? (
                  <button
                    type="button"
                    className="next-avail-banner"
                    onClick={() => {
                      setDate(doctor.next_available_date!);
                      setWaitNotice(null);
                      setWaitError(null);
                    }}
                  >
                    ⚡ Lịch trống gần nhất:{" "}
                    <strong>{formatDate(`${doctor.next_available_date}T00:00:00+07:00`)}</strong> →
                    Chuyển nhanh
                  </button>
                ) : null}

                <DateAvailabilityStrip
                  doctorId={doctor.id}
                  selectedDate={date}
                  onSelectDate={(nextDate) => {
                    setDate(nextDate);
                    setWaitNotice(null);
                    setWaitError(null);
                  }}
                />

                <label className="field field--inline">
                  <span>Ngày khám</span>
                  <input
                    type="date"
                    value={date}
                    min={todayInBookingZone()}
                    onChange={(event) => {
                      setDate(event.target.value);
                      setWaitNotice(null);
                      setWaitError(null);
                    }}
                  />
                </label>

                <SlotMap
                  entries={slotMapQuery.data}
                  isLoading={slotMapQuery.isPending}
                  error={slotMapQuery.error ? describeError(slotMapQuery.error) : null}
                  selectedSlot={null}
                  holdExpiresAt={null}
                  disabled={false}
                  onSelect={(startsAt) => {
                    goTo(
                      siteHref("booking", {
                        specialty: doctor.specialty.id,
                        doctor: doctor.id,
                        date,
                        slot: startsAt,
                      }),
                    );
                  }}
                  onRetry={() => {
                    void slotMapQuery.refetch();
                  }}
                />

                {!slotMapQuery.isPending && !hasAvailableOnSelectedDay ? (
                  <div className="waitlist-box">
                    <p className="waitlist-box__title">Ngày này hiện hết khung giờ trống</p>
                    <p className="waitlist-box__desc">
                      Đăng ký danh sách chờ để nhận thông báo ngay khi có người huỷ lịch.
                    </p>
                    {account ? (
                      <div className="waitlist-box__controls">
                        <select
                          aria-label="Buổi mong muốn"
                          value={waitPeriod}
                          onChange={(e) => {
                            setWaitPeriod(e.target.value as WaitlistPeriod);
                          }}
                        >
                          <option value="any">Cả ngày</option>
                          <option value="morning">Buổi sáng</option>
                          <option value="afternoon">Buổi chiều</option>
                        </select>
                        <button
                          type="button"
                          className="button button--primary button--sm"
                          disabled={waitlistMutation.isPending}
                          onClick={() => {
                            waitlistMutation.mutate();
                          }}
                        >
                          {waitlistMutation.isPending
                            ? "Đang đăng ký…"
                            : "Báo tôi khi có lịch trống"}
                        </button>
                      </div>
                    ) : (
                      <a className="button button--ghost button--sm" href={siteHref("sign-in")}>
                        Đăng nhập để nhận thông báo lịch trống
                      </a>
                    )}
                    {waitNotice ? <StatusBanner message={waitNotice} /> : null}
                    {waitError ? <ErrorBanner message={waitError} /> : null}
                  </div>
                ) : null}
              </section>
            </aside>
          </div>
        )}
      </main>
    </SiteFrame>
  );
}
