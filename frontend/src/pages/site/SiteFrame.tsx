import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchVersion } from "../../api/clinic";
import { CLINIC_INFO, hotlineHref } from "../../clinicInfo";
import { FloatingHotline } from "../../components/FloatingHotline";
import { MedicalCrossIcon, PhoneIcon } from "../../components/Icons";
import { MobileBottomNav } from "../../components/MobileBottomNav";
import { NotificationBell } from "../../components/NotificationBell";
import { SiteFooter } from "../../components/SiteFooter";
import { ROLE_LABELS } from "../../labels";
import { useSignOut } from "../../session";
import type { Account } from "../../types";
import { siteHref, type SitePage } from "./routes";

interface SiteFrameProps {
  /** The signed-in patient; none for a visitor. */
  account?: Account;
  page: SitePage;
  /** The page shows the sign-in form, so the header leaves out its sign-in link. */
  signingIn?: boolean;
  title: string;
  subtitle: string;
  /** Render the rich landing hero (only used on HomePage); subpages get a crisp compact header. */
  heroMode?: "home" | "subpage";
  heroActions?: ReactNode;
  heroExtra?: ReactNode;
  children: ReactNode;
}

/** Modern consumer booking chrome: sticky white navbar, landing hero OR compact subpage band,
 * rich clinic footer, mobile bottom navigation, and quick hotline button. */
export function SiteFrame({
  account,
  page,
  signingIn = false,
  title,
  subtitle,
  heroMode = "subpage",
  heroActions,
  heroExtra,
  children,
}: SiteFrameProps): ReactNode {
  const signOut = useSignOut();
  const versionQuery = useQuery({
    queryKey: ["version"],
    queryFn: fetchVersion,
    retry: 1,
    staleTime: 30_000,
  });

  const links: [Exclude<SitePage, "doctor-detail">, string][] = [
    ["home", "Trang chủ"],
    ["doctors", "Bác sĩ"],
    ["booking", "Đặt lịch"],
    ["lookup", "Tra cứu"],
  ];
  if (account) {
    links.push(["visits", "Lịch của tôi"]);
    links.push(["profile", "Hồ sơ"]);
  }

  return (
    <div className="app app--site">
      <header className="site-topbar">
        <div className="container site-topbar__inner">
          <a className="site-brand" href={siteHref("home")} aria-label={CLINIC_INFO.name}>
            <span className="site-brand__mark" aria-hidden="true">
              <MedicalCrossIcon />
            </span>
            <span className="site-brand__text">
              <strong className="site-brand__name">{CLINIC_INFO.name}</strong>
              <span className="site-brand__tagline">{CLINIC_INFO.tagline}</span>
            </span>
          </a>

          <nav className="site-topbar__nav" aria-label="Trang">
            <ul className="site-topbar__nav-list">
              {links.map(([target, label]) => {
                const isCurrent =
                  target === page || (target === "doctors" && page === "doctor-detail");
                return (
                  <li key={target}>
                    <a
                      className="site-topbar__link"
                      href={siteHref(target)}
                      aria-current={isCurrent ? "page" : undefined}
                    >
                      {label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="site-topbar__actions">
            <a className="site-topbar__hotline" href={hotlineHref()} title="Gọi tổng đài đặt khám">
              <PhoneIcon />
              <span>{CLINIC_INFO.hotline}</span>
            </a>

            {account ? (
              <>
                <NotificationBell />
                <a className="site-account-chip" href={siteHref("profile")} data-testid="account">
                  <strong>{account.full_name}</strong>
                  <span>{ROLE_LABELS[account.role]}</span>
                </a>
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  disabled={signOut.isPending}
                  onClick={() => {
                    signOut.mutate();
                  }}
                >
                  Đăng xuất
                </button>
              </>
            ) : signInHref(signingIn) ? (
              <a className="button button--primary button--sm" href={siteHref("sign-in")}>
                Đăng nhập
              </a>
            ) : null}
          </div>
        </div>
      </header>

      {heroMode === "home" ? (
        <section className="site-hero">
          <div className="container site-hero__inner">
            <div className="site-hero__copy">
              <span className="site-hero__eyebrow">Đặt khám trực tuyến · Real-time</span>
              <h1>{title}</h1>
              <p className="site-hero__subtitle">{subtitle}</p>
              {heroActions ? <div className="site-hero__actions">{heroActions}</div> : null}
            </div>
            {heroExtra}
          </div>
        </section>
      ) : (
        <section className="site-subband">
          <div className="container site-subband__inner">
            <div>
              <h1>{title}</h1>
              <p className="site-subband__subtitle">{subtitle}</p>
            </div>
            {heroActions ? <div className="site-subband__actions">{heroActions}</div> : null}
          </div>
        </section>
      )}

      <div className="site-main">{children}</div>

      <SiteFooter
        version={versionQuery.data}
        isLoading={versionQuery.isPending}
        isError={versionQuery.isError}
      />
      <FloatingHotline />
      <MobileBottomNav account={account} page={page} />
    </div>
  );
}

function signInHref(signingIn: boolean): boolean {
  return !signingIn;
}
