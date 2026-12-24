import type { ReactNode } from "react";
import { UserIcon } from "../components/Icons";
import { PageFrame } from "../components/PageFrame";
import { hashParts, useHash } from "../hashRoute";
import type { Account } from "../types";
import { DashboardSection } from "./admin/DashboardSection";
import { DoctorsSection } from "./admin/DoctorsSection";
import { VisitsSection } from "./admin/VisitsSection";
import { PatientsSection } from "./admin/PatientsSection";
import { PharmacySection } from "./admin/PharmacySection";
import { PrescriptionsSection } from "./admin/PrescriptionsSection";
import { RoomsSection } from "./admin/RoomsSection";
import { StaffSection } from "./admin/StaffSection";
import { ADMIN_SECTIONS, sectionHref, useAdminRoute, type AdminRoute } from "./admin/sections";
import { ProfilePage } from "./site/ProfilePage";

function SectionContent({
  route,
  account,
}: {
  route: AdminRoute;
  account: Account;
}): ReactNode {
  switch (route.section) {
    case "tong-quan":
      return <DashboardSection />;
    case "bac-si":
      return <DoctorsSection />;
    case "nhan-su":
      return <StaffSection currentAccount={account} />;
    case "lich-kham":
      return <VisitsSection />;
    case "benh-nhan":
      return <PatientsSection patientId={route.path[0]} />;
    case "phong-kham":
      return <RoomsSection />;
    case "don-thuoc":
      return <PrescriptionsSection />;
    case "nha-thuoc":
      return <PharmacySection />;
  }
}

/** The administration page: a sidebar of sections on the left, the open one on the right. The
 * open section follows the URL hash (`#/bac-si`), so a reload or the back button keeps it. No
 * accounts are made here but doctors': administrators come from `python -m app.cli
 * create-staff`. */
export function AdminPage({ account }: { account: Account }): ReactNode {
  const parts = hashParts(useHash());
  const route = useAdminRoute();
  if (parts[0] === "ho-so") {
    return <ProfilePage account={account} />;
  }
  const section = route.section;
  const open = ADMIN_SECTIONS.find((entry) => entry.id === section) ?? ADMIN_SECTIONS[0];

  return (
    <PageFrame title="Quản trị phòng khám" subtitle={open.subtitle} account={account} compact>
      <div className="container admin-layout">
        <nav className="admin-nav" aria-label="Mục quản trị">
          <ul className="admin-nav__list">
            {ADMIN_SECTIONS.map((entry) => (
              <li key={entry.id}>
                <a
                  className="admin-nav__link"
                  href={sectionHref(entry.id)}
                  aria-current={entry.id === section ? "page" : undefined}
                >
                  <span className="admin-nav__icon" aria-hidden="true">
                    {entry.icon}
                  </span>
                  {entry.label}
                </a>
              </li>
            ))}
            <li>
              <a className="admin-nav__link" href="#/ho-so">
                <span className="admin-nav__icon" aria-hidden="true">
                  <UserIcon />
                </span>
                Hồ sơ cá nhân
              </a>
            </li>
          </ul>
        </nav>
        <main className="admin-main" aria-label={open.label}>
          <SectionContent route={route} account={account} />
        </main>
      </div>
    </PageFrame>
  );
}
