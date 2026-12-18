import type { ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";

interface PaginationProps {
  /** Names the list, as in "Phân trang lịch khám". */
  label: string;
  page: number;
  pageSize: number;
  total: number;
  /** What the list holds, after the count: "lịch", "bệnh nhân". */
  unit: string;
  onPageChange: (page: number) => void;
}

/** Previous and next under a list, shown only when it has more than one page. */
export function Pagination({
  label,
  page,
  pageSize,
  total,
  unit,
  onPageChange,
}: PaginationProps): ReactNode {
  if (total <= pageSize) {
    return null;
  }
  const totalPages = Math.ceil(total / pageSize);
  return (
    <nav className="pagination" aria-label={label}>
      <button
        type="button"
        className="button button--ghost"
        disabled={page === 0}
        onClick={() => {
          onPageChange(page - 1);
        }}
      >
        <ChevronLeftIcon />
        Trang trước
      </button>
      <span className="pagination__status">
        Trang {page + 1}/{totalPages} · {total} {unit}
      </span>
      <button
        type="button"
        className="button button--ghost"
        disabled={page + 1 >= totalPages}
        onClick={() => {
          onPageChange(page + 1);
        }}
      >
        Trang sau
        <ChevronRightIcon />
      </button>
    </nav>
  );
}
