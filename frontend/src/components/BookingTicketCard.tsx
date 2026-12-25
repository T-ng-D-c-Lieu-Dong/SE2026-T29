import { useState, type ReactNode } from "react";
import { CLINIC_INFO, PRE_VISIT_CHECKLIST } from "../clinicInfo";
import { downloadVisitIcs } from "../ics";
import { doctorLabel, formatMoney, RELATIONSHIP_LABELS } from "../labels";
import { siteHref } from "../pages/site/routes";
import { formatDate, formatTime } from "../time";
import type { FamilyRelationship, Visit, VisitDoctor, VisitStatus } from "../types";
import { CalendarCheckIcon, CheckCircleIcon, MapPinIcon } from "./Icons";
import { QrCodeSvg } from "./QrCodeSvg";
import { StatusBadge } from "./StatusBadge";

interface TicketData {
  bookingCode: string;
  startsAt: string;
  status: VisitStatus;
  doctor: VisitDoctor;
  consultationFee?: number;
  patientName?: string | null;
  patientRelationship?: FamilyRelationship | null;
  queueNumber?: number | null;
  currentQueueNumber?: number | null;
  aheadInQueue?: number | null;
  estimatedWaitMinutes?: number | null;
}

interface BookingTicketCardProps {
  data: TicketData;
  /** Full Visit enables `.ics` calendar export. */
  visitForIcs?: Visit;
  headline?: string;
  subline?: string;
  showVisitsLink?: boolean;
  onBookAnother?: () => void;
}

export function BookingTicketCard({
  data,
  visitForIcs,
  headline,
  subline,
  showVisitsLink = false,
  onBookAnother,
}: BookingTicketCardProps): ReactNode {
  const [copied, setCopied] = useState(false);

  return (
    <div className="eticket">
      {headline ? (
        <div className="eticket__banner">
          <CheckCircleIcon className="eticket__banner-icon" />
          <div>
            <h3>{headline}</h3>
            {subline ? <p>{subline}</p> : null}
          </div>
        </div>
      ) : null}

      <div className="eticket__body">
        <div className="eticket__qr-box">
          <QrCodeSvg value={`ANTAM-VISIT:${data.bookingCode}`} size={152} />
          <p className="eticket__code-label">Mã check-in</p>
          <p className="eticket__code">{data.bookingCode}</p>
          <button
            type="button"
            className="button button--ghost button--sm"
            onClick={() => {
              void navigator.clipboard?.writeText(data.bookingCode);
              setCopied(true);
            }}
          >
            {copied ? "Đã sao chép mã" : `Sao chép mã ${data.bookingCode}`}
          </button>
        </div>

        <div className="eticket__details">
          <div className="eticket__status-row">
            <StatusBadge status={data.status} />
            {data.queueNumber ? (
              <span className="queue-pill">Số thứ tự #{data.queueNumber}</span>
            ) : null}
          </div>

          <p className="eticket__datetime">
            {formatTime(data.startsAt)} · {formatDate(data.startsAt)}
          </p>

          <dl className="eticket__meta">
            <div>
              <dt>Bác sĩ</dt>
              <dd>{doctorLabel(data.doctor)}</dd>
            </div>
            <div>
              <dt>Chuyên khoa & Phòng</dt>
              <dd>
                {data.doctor.specialty_name}
                {data.doctor.room ? ` · ${data.doctor.room}` : ""}
              </dd>
            </div>
            {data.patientName ? (
              <div>
                <dt>Người đi khám</dt>
                <dd>
                  {data.patientName}
                  {data.patientRelationship
                    ? ` (${RELATIONSHIP_LABELS[data.patientRelationship]})`
                    : ""}
                </dd>
              </div>
            ) : null}
            {data.consultationFee !== undefined ? (
              <div>
                <dt>Giá khám dự kiến</dt>
                <dd>{formatMoney(data.consultationFee)} (thanh toán tại phòng khám)</dd>
              </div>
            ) : null}
            <div>
              <dt>Địa chỉ</dt>
              <dd>{CLINIC_INFO.address}</dd>
            </div>
          </dl>

          {data.status === "checked_in" && data.queueNumber ? (
            <div className="eticket__live-queue" aria-live="polite">
              <span className="live-dot" aria-hidden="true" />
              <span>
                Đang khám:{" "}
                <strong>
                  {data.currentQueueNumber ? `STT #${data.currentQueueNumber}` : "Sắp bắt đầu"}
                </strong>{" "}
                · Trước bạn: <strong>{data.aheadInQueue ?? 0} lượt</strong>
                {data.estimatedWaitMinutes !== undefined && data.estimatedWaitMinutes !== null
                  ? ` · Dự kiến chờ ~${data.estimatedWaitMinutes} phút`
                  : ""}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="eticket__prep">
        <p className="eticket__prep-title">
          <CalendarCheckIcon /> Chuẩn bị trước khi đến khám
        </p>
        <ul>
          {PRE_VISIT_CHECKLIST.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>

      <div className="eticket__actions">
        {visitForIcs ? (
          <button
            type="button"
            className="button button--ghost button--sm"
            onClick={() => {
              downloadVisitIcs(visitForIcs);
            }}
          >
            Thêm vào lịch (.ics)
          </button>
        ) : null}
        <button
          type="button"
          className="button button--ghost button--sm"
          onClick={() => {
            window.print();
          }}
        >
          In phiếu khám
        </button>
        <a
          className="button button--ghost button--sm"
          href={CLINIC_INFO.mapsUrl}
          target="_blank"
          rel="noreferrer"
        >
          <MapPinIcon className="button__icon" />
          Chỉ đường
        </a>
        {showVisitsLink ? (
          <a className="button button--primary button--sm" href={siteHref("visits")}>
            Xem lịch của tôi
          </a>
        ) : null}
        {onBookAnother ? (
          <button type="button" className="button button--ghost button--sm" onClick={onBookAnother}>
            Đặt thêm lịch khác
          </button>
        ) : null}
      </div>
    </div>
  );
}
