import type { ReactNode } from "react";
import { PageFrame, type NavLink } from "../../components/PageFrame";
import { doctorLabel } from "../../labels";
import type { Account } from "../../types";

export type DoctorSection = "queue" | "schedule" | "patients" | "stats" | "profile";

interface DoctorLayoutProps {
  account: Account;
  section: DoctorSection;
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function DoctorLayout({
  account,
  section,
  title,
  subtitle,
  children,
}: DoctorLayoutProps): ReactNode {
  const nav: NavLink[] = [
    { href: "#/kham-benh", label: "Hàng đợi hôm nay", current: section === "queue" },
    { href: "#/kham-benh/lich", label: "Lịch & Nghỉ phép", current: section === "schedule" },
    { href: "#/kham-benh/benh-nhan", label: "Bệnh nhân", current: section === "patients" },
    { href: "#/kham-benh/thong-ke", label: "Thống kê", current: section === "stats" },
    { href: "#/ho-so", label: "Hồ sơ", current: section === "profile" },
  ];

  const doctorSubtitle = account.doctor
    ? `${doctorLabel({ title: account.doctor.title ?? null, full_name: account.doctor.full_name })} · ${account.doctor.specialty_name}${account.doctor.room ? ` · ${account.doctor.room}` : ""}`
    : subtitle;

  return (
    <PageFrame title={title} subtitle={doctorSubtitle || subtitle} account={account} nav={nav}>
      {children}
    </PageFrame>
  );
}
