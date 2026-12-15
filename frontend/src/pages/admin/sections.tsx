import { useSyncExternalStore, type ReactNode } from "react";
import { CalendarCheckIcon, StethoscopeIcon } from "../../components/Icons";

interface AdminSectionInfo {
  /** The part of the URL after `#/`, so a reload or the back button keeps the section. */
  id: string;
  label: string;
  /** One line under the page title while the section is open. */
  subtitle: string;
  icon: ReactNode;
}

/** The administration page's sections, in sidebar order; the first one opens by default. */
export const ADMIN_SECTIONS = [
  {
    id: "bac-si",
    label: "Bác sĩ",
    subtitle: "Thêm, sửa và xoá bác sĩ kèm tài khoản đăng nhập để tiếp nhận lịch khám.",
    icon: <StethoscopeIcon />,
  },
  {
    id: "lich-kham",
    label: "Lịch khám",
    subtitle: "Lịch khám của mọi bác sĩ, lịch đã huỷ, giờ làm và ngày nghỉ.",
    icon: <CalendarCheckIcon />,
  },
] as const satisfies readonly AdminSectionInfo[];

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]["id"];

export function sectionHref(id: AdminSectionId): string {
  return `#/${id}`;
}

/** The section a URL hash names, or the first one for any other hash. */
export function sectionFromHash(hash: string): AdminSectionId {
  const id = hash.replace(/^#\/?/, "");
  return ADMIN_SECTIONS.find((section) => section.id === id)?.id ?? ADMIN_SECTIONS[0].id;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
  };
}

/** The open section, following the URL hash. Links set the hash; nothing else needs to. */
export function useAdminSection(): AdminSectionId {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
  return sectionFromHash(hash);
}
