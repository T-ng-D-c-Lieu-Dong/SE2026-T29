import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describeError } from "./api/client";
import { ErrorBanner } from "./components/Banners";
import { AdminPage } from "./pages/AdminPage";
import { DoctorPortal } from "./pages/doctor/DoctorPortal";
import { PatientSite, PublicSite } from "./pages/site/Site";
import { StaffDayPage } from "./pages/StaffDayPage";
import { createQueryClient } from "./queryClient";
import { useMe } from "./session";

const queryClient = createQueryClient();

export function Shell(): ReactNode {
  const me = useMe();

  if (me.isPending) {
    return (
      <p className="loading loading--page" role="status">
        Đang tải…
      </p>
    );
  }
  if (me.isError) {
    return (
      <main className="container layout layout--single">
        <ErrorBanner
          message={describeError(me.error).message}
          onRetry={() => {
            void me.refetch();
          }}
        />
      </main>
    );
  }
  const account = me.data;
  if (!account) {
    return <PublicSite />;
  }
  switch (account.role) {
    case "patient":
      return <PatientSite account={account} />;
    case "admin":
      return <AdminPage account={account} />;
    case "receptionist":
      return <StaffDayPage account={account} />;
    case "doctor":
      return <DoctorPortal account={account} />;
  }
}

export function App(): ReactNode {
  return (
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  );
}
