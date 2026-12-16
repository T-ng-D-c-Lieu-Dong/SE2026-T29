import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchVersion } from "../api/clinic";
import { useSignOut } from "../session";
import { ROLE_LABELS } from "../labels";
import type { Account } from "../types";
import { MedicalCrossIcon } from "./Icons";
import { VersionFooter } from "./VersionFooter";

interface PageFrameProps {
  title: string;
  subtitle: string;
  account?: Account;
  /** A shorter header, for pages that are work rather than a welcome (administration). */
  compact?: boolean;
  children: ReactNode;
}

/** Header with the clinic's name and the signed-in account, the page, and the version footer. */
export function PageFrame({
  title,
  subtitle,
  account,
  compact = false,
  children,
}: PageFrameProps): ReactNode {
  const signOut = useSignOut();
  const versionQuery = useQuery({
    queryKey: ["version"],
    queryFn: fetchVersion,
    retry: 1,
    staleTime: 30_000,
  });

  return (
    <div className="app">
      <header className={compact ? "hero hero--compact" : "hero"}>
        <svg
          className="hero__pulse"
          viewBox="0 0 1200 120"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M0 80h780l16-28 20 58 24-100 22 88 14-18h324" />
        </svg>
        <div className="container hero__inner">
          <div className="hero__top">
            <div className="brand">
              <span className="brand__mark" aria-hidden="true">
                <MedicalCrossIcon />
              </span>
              <div className="brand__text">
                <p className="brand__name">Phòng khám đa khoa</p>
                <p className="brand__tagline">Đặt lịch khám trực tuyến</p>
              </div>
            </div>
            <div className="hero__account">
              {account ? (
                <>
                  <span className="account-chip" data-testid="account">
                    <strong>{account.full_name}</strong>
                    <span>{ROLE_LABELS[account.role]}</span>
                  </span>
                  <button
                    type="button"
                    className="button button--on-dark button--sm"
                    disabled={signOut.isPending}
                    onClick={() => {
                      signOut.mutate();
                    }}
                  >
                    Đăng xuất
                  </button>
                </>
              ) : null}
            </div>
          </div>
          <div className="hero__intro">
            <h1>{title}</h1>
            <p className="subtitle">{subtitle}</p>
          </div>
        </div>
      </header>

      {children}

      <VersionFooter
        version={versionQuery.data}
        isLoading={versionQuery.isPending}
        isError={versionQuery.isError}
      />
    </div>
  );
}
