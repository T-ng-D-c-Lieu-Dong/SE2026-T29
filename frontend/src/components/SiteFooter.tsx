import type { ReactNode } from "react";
import { CLINIC_INFO, hotlineHref } from "../clinicInfo";
import type { VersionInfo } from "../types";
import { siteHref } from "../pages/site/routes";
import { AlertTriangleIcon, ClockIcon, MapPinIcon, MedicalCrossIcon, PhoneIcon } from "./Icons";
import { VersionFooter } from "./VersionFooter";

interface SiteFooterProps {
  version: VersionInfo | undefined;
  isLoading: boolean;
  isError: boolean;
}

export function SiteFooter({ version, isLoading, isError }: SiteFooterProps): ReactNode {
  return (
    <footer className="clinic-footer">
      <div className="container">
        <div className="clinic-footer__emergency" role="note">
          <AlertTriangleIcon className="clinic-footer__emergency-icon" />
          <p>{CLINIC_INFO.emergencyNote}</p>
        </div>

        <div className="clinic-footer__grid">
          <div className="clinic-footer__col">
            <div className="clinic-footer__brand">
              <span className="site-brand__mark" aria-hidden="true">
                <MedicalCrossIcon />
              </span>
              <div>
                <p className="clinic-footer__name">{CLINIC_INFO.name}</p>
                <p className="clinic-footer__tagline">{CLINIC_INFO.tagline}</p>
              </div>
            </div>
            <p className="clinic-footer__line">
              <MapPinIcon />
              <span>{CLINIC_INFO.address}</span>
            </p>
            <p className="clinic-footer__line">
              <PhoneIcon />
              <a href={hotlineHref()}>Hotline đặt khám: {CLINIC_INFO.hotline}</a>
            </p>
          </div>

          <div className="clinic-footer__col">
            <h3 className="clinic-footer__heading">Giờ tiếp nhận</h3>
            {CLINIC_INFO.openingHours.map((entry) => (
              <p key={entry.days} className="clinic-footer__line">
                <ClockIcon />
                <span>
                  {entry.days}: <strong>{entry.hours}</strong>
                </span>
              </p>
            ))}
            <p className="clinic-footer__muted">{CLINIC_INFO.hoursNote}</p>
          </div>

          <div className="clinic-footer__col">
            <h3 className="clinic-footer__heading">Truy cập nhanh</h3>
            <ul className="clinic-footer__links">
              <li>
                <a href={siteHref("booking")}>Đặt lịch khám trực tuyến</a>
              </li>
              <li>
                <a href={siteHref("doctors")}>Đội ngũ bác sĩ & bảng giá</a>
              </li>
              <li>
                <a href={siteHref("lookup")}>Tra cứu phiếu khám bằng mã</a>
              </li>
              <li>
                <a href={CLINIC_INFO.mapsUrl} target="_blank" rel="noreferrer">
                  Xem bản đồ chỉ đường
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="clinic-footer__bottom">
          <p className="clinic-footer__copy">
            © {new Date().getFullYear()} {CLINIC_INFO.name}. Mọi dữ liệu sức khoẻ được bảo mật.
          </p>
          <VersionFooter version={version} isLoading={isLoading} isError={isError} />
        </div>
      </div>
    </footer>
  );
}
