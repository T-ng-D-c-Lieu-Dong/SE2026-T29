import type { ReactNode } from "react";
import { useHash } from "../../hashRoute";
import type { Account } from "../../types";
import { BookingPage } from "./BookingPage";
import { HomePage } from "./HomePage";
import { MyVisitsPage } from "./MyVisitsPage";
import { ProfilePage } from "./ProfilePage";
import { sitePageFromHash } from "./routes";
import { SignInPage } from "./SignInPage";

/** The site for a visitor: the home page, the free slots to book from, and signing in. A patient
 * page asks to sign in first, then opens. */
export function PublicSite(): ReactNode {
  const page = sitePageFromHash(useHash());
  switch (page) {
    case "home":
      return <HomePage />;
    case "sign-in":
      return <SignInPage page={page} />;
    case "booking":
      return <BookingPage />;
    case "visits":
      return <SignInPage page={page} reason="Đăng nhập để xem lịch khám của bạn." />;
    case "profile":
      return <SignInPage page={page} reason="Đăng nhập để xem và sửa hồ sơ của bạn." />;
  }
}

/** The site for a signed-in patient: the home page, booking, their visits and their profile. */
export function PatientSite({ account }: { account: Account }): ReactNode {
  const page = sitePageFromHash(useHash());
  switch (page) {
    case "home":
      return <HomePage account={account} />;
    case "booking":
      return <BookingPage account={account} />;
    // Signed in already: the sign-in page's link leads to the patient's own visits.
    case "sign-in":
    case "visits":
      return <MyVisitsPage account={account} />;
    case "profile":
      return <ProfilePage account={account} />;
  }
}
