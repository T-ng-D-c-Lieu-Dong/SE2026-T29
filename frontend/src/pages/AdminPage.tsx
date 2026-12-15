import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createDoctor,
  fetchAdminSpecialties,
  fetchAllDoctors,
  fetchStaff,
  removeDoctor,
} from "../api/clinic";
import { ApiError, describeError, type ErrorDescription } from "../api/client";
import { ErrorBanner, StatusBanner } from "../components/Banners";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ClipboardListIcon, StethoscopeIcon } from "../components/Icons";
import { PageFrame } from "../components/PageFrame";
import { doctorLabel, WEEKDAY_LABELS } from "../labels";
import type { Account, Doctor, DoctorRemoved, Specialty, StaffMember } from "../types";

/** The clinic's hours every new doctor gets: DEFAULT_WORKING_HOURS on the server. */
const DEFAULT_HOURS_NOTE =
  "Lịch làm việc mặc định: T2–T6 07:30–11:30 và 13:30–16:30, T7 07:30–11:30.";

/** Doctors, each added together with the account they sign in with to receive their visits,
 * and the doctor list with each doctor's login email, where a doctor can be removed. A new
 * doctor gets the clinic's default hours. Specialties come with the database (migration
 * 20261213_0005); specialties, hours and time off change only through the admin API. No other
 * accounts are made here: administrators come from `python -m app.cli create-staff`. */
export function AdminPage({ account }: { account: Account }): ReactNode {
  const doctorsQuery = useQuery({ queryKey: ["admin-doctors"], queryFn: fetchAllDoctors });
  const specialtiesQuery = useQuery({
    queryKey: ["admin-specialties"],
    queryFn: fetchAdminSpecialties,
  });
  const staffQuery = useQuery({ queryKey: ["staff"], queryFn: fetchStaff });
  const doctors = doctorsQuery.data ?? [];
  const specialties = specialtiesQuery.data ?? [];

  return (
    <PageFrame
      title="Quản trị phòng khám"
      subtitle="Thêm bác sĩ kèm tài khoản đăng nhập để bác sĩ tiếp nhận lịch khám."
      account={account}
    >
      <main className="container layout">
        <div className="side-column">
          <DoctorCreatePanel specialties={specialties} />
        </div>
        <div className="side-column">
          <DoctorsPanel
            doctors={doctors}
            accounts={staffQuery.data ?? []}
            isLoading={doctorsQuery.isPending}
          />
        </div>
      </main>
    </PageFrame>
  );
}

function optionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function DoctorCreatePanel({ specialties }: { specialties: Specialty[] }): ReactNode {
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [title, setTitle] = useState("");
  const [room, setRoom] = useState("");
  const [specialtyId, setSpecialtyId] = useState("");
  const [slotMinutes, setSlotMinutes] = useState("15");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: createDoctor,
    onSuccess: (doctor) => {
      setNotice(`Đã tạo bác sĩ ${doctorLabel(doctor)}, đăng nhập bằng ${doctor.account_email}.`);
      setFullName("");
      setTitle("");
      setRoom("");
      setEmail("");
      setPassword("");
      void queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
      void queryClient.invalidateQueries({ queryKey: ["staff"] });
    },
    onError: () => {
      setNotice(null);
    },
  });
  const activeSpecialties = specialties.filter((specialty) => specialty.is_active);

  return (
    <section className="panel" aria-labelledby="doctor-create-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <StethoscopeIcon />
          </span>
          <div>
            <h2 id="doctor-create-heading">Thêm bác sĩ</h2>
            <p className="panel__subtitle">
              Bác sĩ có tài khoản ngay để đăng nhập và tiếp nhận lịch khám
            </p>
          </div>
        </div>
      </div>

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate({
            specialty_id: specialtyId,
            full_name: fullName.trim(),
            title: optionalText(title),
            room: optionalText(room),
            slot_minutes: Number(slotMinutes),
            account: { email: email.trim(), password },
          });
        }}
      >
        <label className="field">
          <span>Họ và tên</span>
          <input
            name="doctor_full_name"
            required
            maxLength={100}
            value={fullName}
            onChange={(event) => {
              setFullName(event.target.value);
            }}
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Học hàm, học vị (không bắt buộc)</span>
            <input
              name="doctor_title"
              maxLength={60}
              placeholder="BS, ThS.BS, BS.CKI…"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Phòng khám (không bắt buộc)</span>
            <input
              name="doctor_room"
              maxLength={60}
              placeholder="P.101"
              value={room}
              onChange={(event) => {
                setRoom(event.target.value);
              }}
            />
          </label>
        </div>
        <div className="field-row">
          <label className="field">
            <span>Chuyên khoa</span>
            <select
              name="doctor_specialty"
              required
              value={specialtyId}
              onChange={(event) => {
                setSpecialtyId(event.target.value);
              }}
            >
              <option value="">— Chọn chuyên khoa —</option>
              {activeSpecialties.map((specialty) => (
                <option key={specialty.id} value={specialty.id}>
                  {specialty.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Số phút mỗi lượt khám</span>
            <input
              type="number"
              name="doctor_slot_minutes"
              required
              min={5}
              max={240}
              value={slotMinutes}
              onChange={(event) => {
                setSlotMinutes(event.target.value);
              }}
            />
          </label>
        </div>
        <label className="field">
          <span>Email đăng nhập</span>
          <input
            type="email"
            name="doctor_email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Mật khẩu ban đầu (ít nhất 8 ký tự)</span>
          <input
            type="password"
            name="doctor_password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </label>
        <p className="form-note">{DEFAULT_HOURS_NOTE}</p>
        {activeSpecialties.length === 0 ? (
          <p className="form-note">Chưa có chuyên khoa nào đang nhận lịch.</p>
        ) : null}
        {notice ? <StatusBanner message={notice} /> : null}
        {mutation.error ? <ErrorBanner message={describeError(mutation.error).message} /> : null}
        <button type="submit" className="button button--primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Đang tạo…" : "Tạo bác sĩ"}
        </button>
      </form>
    </section>
  );
}

function hoursSummary(doctor: Doctor): string {
  if (doctor.working_hours.length === 0) {
    return "Chưa có lịch làm việc";
  }
  const days = [...new Set(doctor.working_hours.map((block) => block.weekday))].sort();
  return days
    .map((weekday) => {
      const blocks = doctor.working_hours
        .filter((block) => block.weekday === weekday)
        .map((block) => `${block.start}–${block.end}`);
      return `${WEEKDAY_LABELS[weekday]} ${blocks.join(", ")}`;
    })
    .join(" · ");
}

/** How a doctor signs in: their account's email, or why they cannot. */
function loginSummary(doctor: Doctor, account: StaffMember | undefined): string {
  if (!doctor.has_account) {
    return "chưa có tài khoản";
  }
  if (account === undefined) {
    return "có tài khoản";
  }
  return account.is_active ? `đăng nhập: ${account.email}` : `tài khoản ${account.email} đã khoá`;
}

/** What removing a doctor did, for the administrator. */
function removalSummary(doctor: Doctor, removed: DoctorRemoved): string {
  const label = doctorLabel(doctor);
  if (removed.deleted) {
    return removed.account_email === null
      ? `Đã xoá bác sĩ ${label}.`
      : `Đã xoá bác sĩ ${label} và tài khoản ${removed.account_email}.`;
  }
  const account = removed.account_email === null ? "" : `, khoá tài khoản ${removed.account_email}`;
  return (
    `Bác sĩ ${label} đã có ${removed.visits} lịch khám nên được giữ lại để lưu lịch sử: ` +
    `đã ngừng nhận lịch, huỷ ${removed.cancelled_visits} lịch sắp tới${account}.`
  );
}

function DoctorsPanel({
  doctors,
  accounts,
  isLoading,
}: {
  doctors: Doctor[];
  accounts: StaffMember[];
  isLoading: boolean;
}): ReactNode {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<Doctor | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const accountOf = new Map(
    accounts
      .filter((member) => member.doctor_id !== null)
      .map((member) => [member.doctor_id, member]),
  );

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
    void queryClient.invalidateQueries({ queryKey: ["staff"] });
  }

  const removal = useMutation({
    mutationFn: (doctor: Doctor) => removeDoctor(doctor.id),
    onSuccess: (removed, doctor) => {
      setError(null);
      setNotice(removalSummary(doctor, removed));
      setTarget(null);
      refresh();
    },
    onError: (mutationError: unknown) => {
      setNotice(null);
      setError(
        mutationError instanceof ApiError && mutationError.status === 404
          ? { message: "Bác sĩ này không còn trong danh sách. Danh sách đã được tải lại." }
          : describeError(mutationError),
      );
      setTarget(null);
      refresh();
    },
  });

  return (
    <section className="panel" aria-labelledby="doctors-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <ClipboardListIcon />
          </span>
          <div>
            <h2 id="doctors-heading">Bác sĩ và lịch làm việc</h2>
            <p className="panel__subtitle">{doctors.length} bác sĩ</p>
          </div>
        </div>
      </div>
      {notice ? <StatusBanner message={notice} /> : null}
      {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
      {isLoading ? (
        <p className="loading" role="status">
          Đang tải…
        </p>
      ) : (
        <ul className="doctor-roster">
          {doctors.map((doctor) => (
            <li key={doctor.id} className={doctor.is_active ? undefined : "is-inactive"}>
              <div className="doctor-roster__info">
                <span className="cell-strong">
                  {doctorLabel(doctor)} · {doctor.specialty.name}
                </span>
                <span className="cell-meta">
                  {doctor.slot_minutes} phút/lượt · {loginSummary(doctor, accountOf.get(doctor.id))}
                  {doctor.is_active ? "" : " · ngừng nhận lịch"}
                </span>
                <span className="cell-meta">{hoursSummary(doctor)}</span>
              </div>
              <button
                type="button"
                className="button button--danger-ghost button--sm"
                aria-label={`Xoá bác sĩ ${doctorLabel(doctor)}`}
                disabled={removal.isPending}
                onClick={() => {
                  setNotice(null);
                  setError(null);
                  setTarget(doctor);
                }}
              >
                Xoá
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={target !== null}
        title={`Xoá bác sĩ ${target ? doctorLabel(target) : ""}?`}
        description={
          "Bác sĩ chưa từng có lịch khám sẽ bị xoá hẳn, cùng tài khoản đăng nhập. " +
          "Bác sĩ đã có lịch khám được giữ lại để lưu lịch sử: ngừng nhận lịch mới, " +
          "các lịch sắp tới bị huỷ (bệnh nhân thấy “Phòng khám huỷ”) và tài khoản bị khoá."
        }
        confirmLabel="Xoá bác sĩ"
        pendingLabel="Đang xoá…"
        isPending={removal.isPending}
        onConfirm={() => {
          if (target) {
            removal.mutate(target);
          }
        }}
        onCancel={() => {
          if (!removal.isPending) {
            setTarget(null);
          }
        }}
      />
    </section>
  );
}
