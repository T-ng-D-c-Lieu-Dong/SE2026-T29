import { useSyncExternalStore, type ReactNode } from "react";
import {
  CalendarCheckIcon,
  ClipboardListIcon,
  MedicalCrossIcon,
  PillIcon,
  StethoscopeIcon,
  UserIcon,
} from "../../components/Icons";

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
    id: "benh-nhan",
    label: "Bệnh nhân",
    subtitle: "Tìm bệnh nhân, xem lịch sử khám và khoá hoặc mở tài khoản.",
    icon: <UserIcon />,
  },
  {
    id: "phong-kham",
    label: "Phòng khám",
    subtitle: "Các phòng khám của cơ sở; bác sĩ được xếp vào một phòng đang dùng.",
    icon: <MedicalCrossIcon />,
  },
  {
    id: "lich-kham",
    label: "Lịch khám",
    subtitle: "Lịch khám của mọi bác sĩ, lịch đã huỷ, giờ làm và ngày nghỉ.",
    icon: <CalendarCheckIcon />,
  },
  {
    id: "don-thuoc",
    label: "Đơn thuốc",
    subtitle: "Đơn bác sĩ đã kê: phát thuốc cho đơn đang chờ, xem lại đơn đã phát.",
    icon: <ClipboardListIcon />,
  },
  {
    id: "nha-thuoc",
    label: "Nhà thuốc",
    subtitle: "Danh mục thuốc, cảnh báo sắp hết, nhập kho, kiểm kho và lịch sử nhập xuất.",
    icon: <PillIcon />,
  },
] as const satisfies readonly AdminSectionInfo[];

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]["id"];

/** The link to a section, or to a page inside it such as one patient (`#/benh-nhan/<id>`). */
export function sectionHref(id: AdminSectionId, ...path: string[]): string {
  return ["#", id, ...path.map(encodeURIComponent)].join("/");
}

export interface AdminRoute {
  section: AdminSectionId;
  /** What follows the section in the hash, such as a patient's id; empty on the section. */
  path: string[];
}

/** The section a URL hash names and the path inside it; the first section for any other hash. */
export function routeFromHash(hash: string): AdminRoute {
  const [id = "", ...path] = hash.replace(/^#\/?/, "").split("/");
  const section = ADMIN_SECTIONS.find((entry) => entry.id === id);
  if (!section) {
    return { section: ADMIN_SECTIONS[0].id, path: [] };
  }
  return { section: section.id, path: path.filter(Boolean).map(decodeURIComponent) };
}

/** The section a URL hash names, or the first one for any other hash. */
export function sectionFromHash(hash: string): AdminSectionId {
  return routeFromHash(hash).section;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
  };
}

/** The open section and the page inside it, following the URL hash. Links set the hash;
 * nothing else needs to. */
export function useAdminRoute(): AdminRoute {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
  return routeFromHash(hash);
}
