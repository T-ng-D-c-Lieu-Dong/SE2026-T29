import type { ReactNode } from "react";
import type { Account } from "../types";
import { siteHref, type SitePage } from "../pages/site/routes";
import {
  CalendarCheckIcon,
  ClipboardListIcon,
  MedicalCrossIcon,
  StethoscopeIcon,
  UserIcon,
} from "./Icons";

interface MobileBottomNavProps {
  account?: Account;
  page: SitePage;
}

export function MobileBottomNav({ account, page }: MobileBottomNavProps): ReactNode {
  return (
    <nav className="mobile-bottom-nav" aria-label="Điều hướng nhanh">
      <a
        href={siteHref("home")}
        className={`mobile-bottom-nav__item${page === "home" ? " mobile-bottom-nav__item--active" : ""}`}
      >
        <MedicalCrossIcon />
        <span>Trang chủ</span>
      </a>
      <a
        href={siteHref("doctors")}
        className={`mobile-bottom-nav__item${
          page === "doctors" || page === "doctor-detail" ? " mobile-bottom-nav__item--active" : ""
        }`}
      >
        <StethoscopeIcon />
        <span>Bác sĩ</span>
      </a>
      <a
        href={siteHref("booking")}
        className={`mobile-bottom-nav__item mobile-bottom-nav__item--primary${
          page === "booking" ? " mobile-bottom-nav__item--active" : ""
        }`}
      >
        <CalendarCheckIcon />
        <span>Đặt lịch</span>
      </a>
      <a
        href={account ? siteHref("visits") : siteHref("lookup")}
        className={`mobile-bottom-nav__item${
          page === "visits" || page === "lookup" ? " mobile-bottom-nav__item--active" : ""
        }`}
      >
        <ClipboardListIcon />
        <span>{account ? "Lịch khám" : "Tra cứu"}</span>
      </a>
      <a
        href={account ? siteHref("profile") : siteHref("sign-in")}
        className={`mobile-bottom-nav__item${
          page === "profile" || page === "sign-in" ? " mobile-bottom-nav__item--active" : ""
        }`}
      >
        <UserIcon />
        <span>{account ? "Hồ sơ" : "Tài khoản"}</span>
      </a>
    </nav>
  );
}
