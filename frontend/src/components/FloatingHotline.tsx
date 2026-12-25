import type { ReactNode } from "react";
import { CLINIC_INFO, hotlineHref } from "../clinicInfo";
import { PhoneIcon } from "./Icons";

export function FloatingHotline(): ReactNode {
  return (
    <a
      className="floating-hotline"
      href={hotlineHref()}
      aria-label={`Gọi hotline phòng khám ${CLINIC_INFO.hotline}`}
    >
      <PhoneIcon />
      <span>{CLINIC_INFO.hotline}</span>
    </a>
  );
}
