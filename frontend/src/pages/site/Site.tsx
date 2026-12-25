import type { ReactNode } from "react";
import { useHash } from "../../hashRoute";
import type { Account } from "../../types";
import { BookingPage } from "./BookingPage";
import { DoctorDetailPage } from "./DoctorDetailPage";
import { DoctorsDirectoryPage } from "./DoctorsDirectoryPage";
import { HomePage } from "./HomePage";
import { MyVisitsPage } from "./MyVisitsPage";
import { ProfilePage } from "./ProfilePage";
import { PublicLookupPage } from "./PublicLookupPage";
import { doctorIdFromHash, sitePageFromHash } from "./routes";
import { SignInPage } from "./SignInPage";

/** The site for a visitor: home, doctor directory/profile, booking preview, guest lookup, sign-in. */
export function PublicSite(): ReactNode {
  const hash = useHash();
  const page = sitePageFromHash(hash);
  switch (page) {
    case "home":
      return <HomePage />;
    case "doctors":
      return <DoctorsDirectoryPage />;
    case "doctor-detail": {
      const id = doctorIdFromHash(hash);
      return id ? <DoctorDetailPage doctorId={id} /> : <DoctorsDirectoryPage />;
    }
    case "lookup":
      return <PublicLookupPage />;
    case "sign-in":
      return <SignInPage page={page} />;
    case "booking":
      return <BookingPage />;
    case "visits":
      return <SignInPage page={page} reason="Đăng nhập để xem lịch khám của bạn." />;
    case "profile":
      return <SignInPage page={page} reason="Đăng nhập để xem và cập nhật hồ sơ cá nhân." />;
  }
}

/** The site for a signed-in patient: full discovery, booking, lookup, visits, and profile. */
export function PatientSite({ account }: { account: Account }): ReactNode {
  const hash = useHash();
  const page = sitePageFromHash(hash);
  switch (page) {
    case "home":
      return <HomePage account={account} />;
    case "doctors":
      return <DoctorsDirectoryPage account={account} />;
    case "doctor-detail": {
      const id = doctorIdFromHash(hash);
      return id ? (
        <DoctorDetailPage doctorId={id} account={account} />
      ) : (
        <DoctorsDirectoryPage account={account} />
      );
    }
    case "lookup":
      return <PublicLookupPage account={account} />;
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
