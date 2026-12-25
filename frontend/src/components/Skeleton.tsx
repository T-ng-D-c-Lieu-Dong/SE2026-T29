import type { ReactNode } from "react";

export function CardSkeletonList({ count = 3 }: { count?: number }): ReactNode {
  return (
    <div className="skeleton-list" role="status" aria-label="Đang tải dữ liệu">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skeleton-card" aria-hidden="true">
          <div className="skeleton-row">
            <span className="skeleton skeleton--circle" />
            <div className="skeleton-col">
              <span className="skeleton skeleton--title" />
              <span className="skeleton skeleton--line" />
              <span className="skeleton skeleton--short" />
            </div>
          </div>
          <div className="skeleton-chips">
            <span className="skeleton skeleton--chip" />
            <span className="skeleton skeleton--chip" />
            <span className="skeleton skeleton--chip" />
          </div>
        </div>
      ))}
    </div>
  );
}
