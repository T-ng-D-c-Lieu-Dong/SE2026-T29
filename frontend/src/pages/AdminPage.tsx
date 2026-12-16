import type { ReactNode } from "react";
import { PageFrame } from "../components/PageFrame";
import type { Account } from "../types";
import { DoctorsSection } from "./admin/DoctorsSection";
import { VisitsSection } from "./admin/VisitsSection";
import {
  ADMIN_SECTIONS,
  sectionHref,
  useAdminSection,
  type AdminSectionId,
} from "./admin/sections";

function SectionContent({ section }: { section: AdminSectionId }): ReactNode {
  switch (section) {
    case "bac-si":
      return <DoctorsSection />;
    case "lich-kham":
      return <VisitsSection />;
  }
}

/** The administration page: a sidebar of sections on the left, the open one on the right. The
 * open section follows the URL hash (`#/bac-si`), so a reload or the back button keeps it. No
 * accounts are made here but doctors': administrators come from `python -m app.cli
 * create-staff`. */
export function AdminPage({ account }: { account: Account }): ReactNode {
  const section = useAdminSection();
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
          </ul>
        </nav>
        <main className="admin-main" aria-label={open.label}>
          <SectionContent section={section} />
        </main>
      </div>
    </PageFrame>
  );
}
