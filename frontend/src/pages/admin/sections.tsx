import type { ReactNode } from "react";
import { hashParts, useHash } from "../../hashRoute";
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
    id: "tong-quan",
    label: "Tổng quan",
    subtitle: "Số liệu hôm nay, trạng thái trực tiếp các phòng khám và cảnh báo kho thuốc.",
    icon: <ClipboardListIcon />,
  },
  {
    id: "bac-si",
    label: "Bác sĩ",
    subtitle: "Thêm, sửa và xoá bác sĩ kèm tài khoản đăng nhập để tiếp nhận lịch khám.",
    icon: <StethoscopeIcon />,
  },
  {
    id: "nhan-su",
    label: "Nhân sự",
    subtitle: "Tạo tài khoản lễ tân/quản trị và khoá hoặc mở khoá tài khoản nhân sự.",
    icon: <UserIcon />,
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

/** The section a URL hash names; defaults to `bac-si` when empty for backward compatibility. */
export function routeFromHash(hash: string): AdminRoute {
  const [id = "", ...path] = hashParts(hash);
  const section = ADMIN_SECTIONS.find((entry) => entry.id === id);
  if (!section) {
    return { section: "bac-si", path: [] };
  }
  return { section: section.id, path };
}

/** The section a URL hash names, or the first one for any other hash. */
export function sectionFromHash(hash: string): AdminSectionId {
  return routeFromHash(hash).section;
}

/** The open section and the page inside it, following the URL hash. Links set the hash;
 * nothing else needs to. */
export function useAdminRoute(): AdminRoute {
  return routeFromHash(useHash());
}
