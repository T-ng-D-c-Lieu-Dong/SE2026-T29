import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { advanceVisit, fetchDoctors, fetchStaffVisits, fetchVisitDays } from "../api/clinic";
import type { VisitStep } from "../api/clinic";
import { describeError, type ErrorDescription } from "../api/client";
import { ErrorBanner, StatusBanner } from "../components/Banners";
import { DayVisits } from "../components/DayVisits";
import { PrescriptionDialog } from "../components/PrescriptionDialog";
import { ClipboardListIcon, RefreshIcon } from "../components/Icons";
import { PageFrame } from "../components/PageFrame";
import { VisitDayStrip } from "../components/VisitDayStrip";
import { WalkInBookingModal } from "../components/WalkInBookingModal";
import { hashParts, useHash } from "../hashRoute";
import { doctorLabel } from "../labels";
import { formatTime, todayInBookingZone } from "../time";
import type { Account, StaffVisit } from "../types";
import { ProfilePage } from "./site/ProfilePage";

const DONE_MESSAGES: Record<VisitStep, string> = {
  "check-in": "Đã ghi nhận đến khám",
  start: "Đã gọi vào khám",
  "no-show": "Đã đánh dấu vắng",
  complete: "Đã ghi nhận khám xong",
};

/** Reception (and administrators) see every doctor's day; a doctor sees their own. Above the
 * list, the days from today that have visits open their day in one click. Days still to come
 * are only to look at: check-in opens shortly before a visit. */
export function StaffDayPage({ account }: { account: Account }): ReactNode {
  const parts = hashParts(useHash());
  if (parts[0] === "ho-so") {
    return <ProfilePage account={account} />;
  }
  return <StaffDayWorkspace account={account} />;
}

function StaffDayWorkspace({ account }: { account: Account }): ReactNode {
  const view = account.role === "doctor" ? "doctor" : "reception";
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => todayInBookingZone());
  const [doctorId, setDoctorId] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const [prescribing, setPrescribing] = useState<StaffVisit | null>(null);
  const [showWalkIn, setShowWalkIn] = useState(false);

  const today = todayInBookingZone();
  const visitsQuery = useQuery({
    queryKey: ["staff-visits", date, doctorId],
    queryFn: () => fetchStaffVisits(date, doctorId || undefined),
    refetchInterval: 30_000,
  });
  // Under "staff-visits" too, so a recorded step refreshes the day counts with the list.
  const daysQuery = useQuery({
    queryKey: ["staff-visits", "days", doctorId],
    queryFn: () => fetchVisitDays(doctorId || undefined),
    refetchInterval: 60_000,
  });
  const upcoming = date > today;

  const chooseDate = (day: string): void => {
    setDate(day);
    setNotice(null);
    setError(null);
  };

  const stepMutation = useMutation({
    mutationFn: ({ visit, step }: { visit: StaffVisit; step: VisitStep }) =>
      advanceVisit(visit.id, step),
    onSuccess: (visit, { step }) => {
      setError(null);
      setNotice(
        `${DONE_MESSAGES[step]}: ${visit.patient?.full_name ?? "bệnh nhân"} lúc ${formatTime(visit.starts_at)}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["staff-visits"] });
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(describeError(mutationError));
      void queryClient.invalidateQueries({ queryKey: ["staff-visits"] });
    },
  });

  const waiting = visitsQuery.data?.filter((visit) => visit.status === "checked_in").length ?? 0;
  const title =
    view === "doctor" && account.doctor
      ? `Lịch khám của ${account.doctor.full_name}`
      : "Lịch khám trong ngày";
  const subtitle =
    view === "doctor"
      ? "Bấm “Đã đến” khi bệnh nhân vào khám và “Đã khám” khi xong lượt. Quá giờ hẹn mà bệnh nhân không đến thì bấm “Vắng”."
      : "Check-in khi bệnh nhân đến quầy; đánh dấu vắng khi đã quá giờ hẹn.";

  return (
    <PageFrame
      title={title}
      subtitle={subtitle}
      account={account}
      nav={[
        { href: "#/", label: "Lịch trong ngày", current: true },
        { href: "#/ho-so", label: "Hồ sơ", current: false },
      ]}
    >
      <main className="container layout layout--single">
        <section className="panel" aria-labelledby="day-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <ClipboardListIcon />
              </span>
              <div>
                <h2 id="day-heading">
                  {view === "doctor" ? "Bệnh nhân trong ngày" : "Danh sách lịch"}
                </h2>
                <p className="panel__subtitle">
                  {visitsQuery.data
                    ? `${visitsQuery.data.length} lịch · ${waiting} đang chờ khám`
                    : " "}
                </p>
              </div>
            </div>
            <div className="toolbar">
              <label className="field field--inline">
                <span>Ngày</span>
                <input
                  type="date"
                  name="day"
                  value={date}
                  onChange={(event) => {
                    chooseDate(event.target.value);
                  }}
                />
              </label>
              {view === "reception" ? (
                <>
                  <DoctorFilter value={doctorId} onChange={setDoctorId} />
                  <button
                    type="button"
                    className="button button--primary button--sm"
                    onClick={() => {
                      setShowWalkIn(true);
                    }}
                  >
                    + Đặt lịch tại quầy
                  </button>
                </>
              ) : null}
              <button
                type="button"
                className="button button--ghost button--sm"
                onClick={() => {
                  void visitsQuery.refetch();
                  void daysQuery.refetch();
                }}
              >
                <RefreshIcon />
                Tải lại
              </button>
            </div>
          </div>

          <VisitDayStrip
            days={daysQuery.data}
            today={today}
            selected={date}
            onSelect={chooseDate}
          />

          {upcoming ? (
            <p className="form-note">
              Ngày chưa tới: chỉ xem lịch. Các nút “Đã đến”, “Vắng”, “Đã khám” hiện vào ngày khám.
            </p>
          ) : null}

          <div className="feedback">
            {notice ? <StatusBanner message={notice} /> : null}
            {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
          </div>

          <DayVisits
            view={view}
            visits={visitsQuery.data}
            isLoading={visitsQuery.isPending}
            error={visitsQuery.error ? describeError(visitsQuery.error) : null}
            pendingId={stepMutation.isPending ? (stepMutation.variables?.visit.id ?? null) : null}
            canAct={!upcoming}
            onStep={(visit, step) => {
              setNotice(null);
              setError(null);
              stepMutation.mutate({ visit, step });
            }}
            onPrescribe={(visit) => {
              setNotice(null);
              setError(null);
              setPrescribing(visit);
            }}
            onRetry={() => {
              void visitsQuery.refetch();
            }}
          />
        </section>
      </main>
      {prescribing ? (
        <PrescriptionDialog
          key={prescribing.id}
          visit={prescribing}
          onSaved={() => {
            setNotice(`Đã lưu đơn thuốc cho ${prescribing.patient?.full_name ?? "bệnh nhân"}.`);
            setPrescribing(null);
            void queryClient.invalidateQueries({ queryKey: ["staff-visits"] });
            void queryClient.invalidateQueries({
              queryKey: ["visit-prescription", prescribing.id],
            });
          }}
          onClose={() => {
            setPrescribing(null);
          }}
        />
      ) : null}
      {showWalkIn ? (
        <WalkInBookingModal
          onSuccess={(created) => {
            setShowWalkIn(false);
            setError(null);
            setNotice(
              `Đã tạo lịch tại quầy (${created.booking_code ?? "—"})${
                created.queue_number ? ` · STT #${created.queue_number}` : ""
              }.`,
            );
          }}
          onClose={() => {
            setShowWalkIn(false);
          }}
        />
      ) : null}
    </PageFrame>
  );
}

function DoctorFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (doctorId: string) => void;
}): ReactNode {
  const doctorsQuery = useQuery({ queryKey: ["doctors", "all"], queryFn: () => fetchDoctors() });

  return (
    <label className="field field--inline">
      <span>Bác sĩ</span>
      <select
        name="doctor"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        <option value="">Tất cả bác sĩ</option>
        {doctorsQuery.data?.map((doctor) => (
          <option key={doctor.id} value={doctor.id}>
            {doctorLabel(doctor)} — {doctor.specialty.name}
          </option>
        ))}
      </select>
    </label>
  );
}
