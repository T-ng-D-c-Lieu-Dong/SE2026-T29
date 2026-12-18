import type { ReactNode } from "react";
import { PageFrame, type NavLink } from "../../components/PageFrame";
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
  heroActions?: ReactNode;
  children: ReactNode;
}

/** The header of the public site and of a patient's pages: the clinic, links to its pages, and
 * the account or a sign-in link. */
export function SiteFrame({
  account,
  page,
  signingIn = false,
  title,
  subtitle,
  heroActions,
  children,
}: SiteFrameProps): ReactNode {
  const links: [SitePage, string][] = [
    ["home", "Trang chủ"],
    ["booking", "Đặt lịch"],
  ];
  if (account) {
    links.push(["visits", "Lịch của tôi"]);
    links.push(["profile", "Hồ sơ"]);
  }
  const nav: NavLink[] = links.map(([target, label]) => ({
    href: siteHref(target),
    label,
    current: target === page,
  }));

  return (
    <PageFrame
      title={title}
      subtitle={subtitle}
      account={account}
      nav={nav}
      signInHref={signingIn ? undefined : siteHref("sign-in")}
      heroActions={heroActions}
    >
      {children}
    </PageFrame>
  );
}
