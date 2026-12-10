import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchVersion } from "../api/clinic";
import { useSignOut } from "../session";
import { ROLE_LABELS } from "../labels";
import type { Account } from "../types";
import { CalendarCheckIcon } from "./Icons";
import { EnvironmentBadge, VersionFooter } from "./VersionFooter";

interface PageFrameProps {
  title: string;
  subtitle: string;
  account?: Account;
  children: ReactNode;
}

/** Header with the clinic's name and the signed-in account, the page, and the version footer. */
export function PageFrame({ title, subtitle, account, children }: PageFrameProps): ReactNode {
  const signOut = useSignOut();
  const versionQuery = useQuery({
    queryKey: ["version"],
    queryFn: fetchVersion,
    retry: 1,
    staleTime: 30_000,
  });

  return (
    <div className="app">
      <header className="hero">
        <div className="container hero__inner">
          <div className="hero__top">
            <div className="brand">
              <span className="brand__mark" aria-hidden="true">
                <CalendarCheckIcon />
              </span>
              <p className="eyebrow">Phòng khám đa khoa</p>
            </div>
            <div className="hero__account">
              <EnvironmentBadge environment={versionQuery.data?.environment} />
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
