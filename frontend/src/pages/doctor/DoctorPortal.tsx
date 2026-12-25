import type { ReactNode } from "react";
import { hashParts, useHash } from "../../hashRoute";
import type { Account } from "../../types";
import { ProfilePage } from "../site/ProfilePage";
import { DoctorExamPage } from "./DoctorExamPage";
import { DoctorPatientsPage } from "./DoctorPatientsPage";
import { DoctorQueuePage } from "./DoctorQueuePage";
import { DoctorSchedulePage } from "./DoctorSchedulePage";
import { DoctorStatsPage } from "./DoctorStatsPage";

export function DoctorPortal({ account }: { account: Account }): ReactNode {
  const parts = hashParts(useHash());

  if (parts[0] === "ho-so") {
    return <ProfilePage account={account} />;
  }
  if (parts[0] === "kham-benh" && parts[1] === "lich") {
    return <DoctorSchedulePage account={account} />;
  }
  if (parts[0] === "kham-benh" && parts[1] === "thong-ke") {
    return <DoctorStatsPage account={account} />;
  }
  if (parts[0] === "kham-benh" && parts[1] === "benh-nhan") {
    return <DoctorPatientsPage account={account} />;
  }
  if (parts[0] === "kham-benh" && parts[1] === "ca" && parts[2]) {
    return <DoctorExamPage account={account} appointmentId={parts[2]} />;
  }
  return <DoctorQueuePage account={account} />;
}
