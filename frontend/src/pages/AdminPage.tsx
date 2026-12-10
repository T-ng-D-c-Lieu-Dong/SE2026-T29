import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addTimeOff, createStaff, fetchAllDoctors, fetchStaff } from "../api/clinic";
import { describeError } from "../api/client";
import { ErrorBanner, StatusBanner } from "../components/Banners";
import { CalendarIcon, ClipboardListIcon, UserIcon } from "../components/Icons";
import { PageFrame } from "../components/PageFrame";
import { doctorLabel, ROLE_LABELS, WEEKDAY_LABELS } from "../labels";
import { clinicTimeToIso } from "../time";
import type { Account, Doctor, StaffRole } from "../types";

/** Staff accounts, doctors' time off and the doctor list. Specialties and doctors themselves
 * are created through the admin API or ``python -m app.cli seed-demo``. */
export function AdminPage({ account }: { account: Account }): ReactNode {
  const doctorsQuery = useQuery({ queryKey: ["admin-doctors"], queryFn: fetchAllDoctors });
  const doctors = doctorsQuery.data ?? [];

  return (
    <PageFrame
      title="Quản trị phòng khám"
      subtitle="Cấp tài khoản cho nhân viên, ghi ngày nghỉ của bác sĩ và xem lịch làm việc."
      account={account}
    >
      <main className="container layout">
        <div className="side-column">
          <StaffPanel doctors={doctors} />
        </div>
        <div className="side-column">
          <TimeOffPanel doctors={doctors} />
          <DoctorsPanel doctors={doctors} isLoading={doctorsQuery.isPending} />
        </div>
      </main>
    </PageFrame>
  );
}

function StaffPanel({ doctors }: { doctors: Doctor[] }): ReactNode {
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("receptionist");
  const [doctorId, setDoctorId] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const staffQuery = useQuery({ queryKey: ["staff"], queryFn: fetchStaff });
  const mutation = useMutation({
    mutationFn: createStaff,
    onSuccess: (member) => {
      setNotice(`Đã tạo tài khoản ${ROLE_LABELS[member.role]} cho ${member.email}.`);
      setFullName("");
      setEmail("");
      setPassword("");
      setDoctorId("");
      void queryClient.invalidateQueries({ queryKey: ["staff"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
    },
    onError: () => {
      setNotice(null);
    },
  });
  const unlinkedDoctors = doctors.filter((doctor) => !doctor.has_account);

  return (
    <section className="panel" aria-labelledby="staff-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <UserIcon />
          </span>
          <div>
            <h2 id="staff-heading">Tài khoản nhân viên</h2>
            <p className="panel__subtitle">Bệnh nhân tự đăng ký; nhân viên do quản trị tạo</p>
          </div>
        </div>
      </div>

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate({
            full_name: fullName.trim(),
            email: email.trim(),
            role,
            doctor_id: role === "doctor" ? doctorId : null,
            password,
          });
        }}
      >
        <label className="field">
          <span>Họ và tên</span>
          <input
            name="staff_full_name"
            required
            maxLength={100}
            value={fullName}
            onChange={(event) => {
              setFullName(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Email đăng nhập</span>
          <input
            type="email"
            name="staff_email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Vai trò</span>
            <select
              name="staff_role"
              value={role}
              onChange={(event) => {
                setRole(event.target.value as StaffRole);
              }}
            >
              <option value="receptionist">Lễ tân</option>
              <option value="doctor">Bác sĩ</option>
              <option value="admin">Quản trị</option>
            </select>
          </label>
          {role === "doctor" ? (
            <label className="field">
              <span>Là bác sĩ</span>
              <select
                name="staff_doctor"
                required
                value={doctorId}
                onChange={(event) => {
                  setDoctorId(event.target.value);
                }}
              >
                <option value="">— Chọn bác sĩ —</option>
                {unlinkedDoctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctorLabel(doctor)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <label className="field">
          <span>Mật khẩu ban đầu (ít nhất 8 ký tự)</span>
          <input
            type="password"
            name="staff_password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </label>
        {notice ? <StatusBanner message={notice} /> : null}
        {mutation.error ? <ErrorBanner message={describeError(mutation.error).message} /> : null}
        <button type="submit" className="button button--primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Đang tạo…" : "Tạo tài khoản"}
        </button>
      </form>

      {staffQuery.data && staffQuery.data.length > 0 ? (
        <table className="table">
          <caption className="sr-only">Nhân viên</caption>
          <thead>
            <tr>
              <th scope="col">Nhân viên</th>
              <th scope="col">Vai trò</th>
            </tr>
          </thead>
          <tbody>
            {staffQuery.data.map((member) => (
              <tr key={member.id}>
                <td data-label="Nhân viên">
                  <span className="cell-strong">{member.full_name}</span>
                  <span className="cell-meta">{member.email}</span>
                </td>
                <td data-label="Vai trò">{ROLE_LABELS[member.role]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

function TimeOffPanel({ doctors }: { doctors: Doctor[] }): ReactNode {
  const [doctorId, setDoctorId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () =>
      addTimeOff(doctorId, {
        starts_at: clinicTimeToIso(startsAt),
        ends_at: clinicTimeToIso(endsAt),
        reason: reason.trim() === "" ? null : reason.trim(),
      }),
    onSuccess: (timeOff) => {
      setNotice(
        timeOff.cancelled_visits > 0
          ? `Đã ghi ngày nghỉ và huỷ ${timeOff.cancelled_visits} lịch khám trong thời gian đó.`
          : "Đã ghi ngày nghỉ. Không có lịch khám nào bị ảnh hưởng.",
      );
      setReason("");
    },
    onError: () => {
      setNotice(null);
    },
  });

  return (
    <section className="panel" aria-labelledby="time-off-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <CalendarIcon />
          </span>
          <div>
            <h2 id="time-off-heading">Ngày nghỉ của bác sĩ</h2>
            <p className="panel__subtitle">
              Lịch đã đặt trong thời gian nghỉ sẽ bị huỷ (giờ Việt Nam)
            </p>
          </div>
        </div>
      </div>
      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        <label className="field">
          <span>Bác sĩ</span>
          <select
            name="time_off_doctor"
            required
            value={doctorId}
            onChange={(event) => {
              setDoctorId(event.target.value);
            }}
          >
            <option value="">— Chọn bác sĩ —</option>
            {doctors
              .filter((doctor) => doctor.is_active)
              .map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctorLabel(doctor)} — {doctor.specialty.name}
                </option>
              ))}
          </select>
        </label>
        <div className="field-row">
          <label className="field">
            <span>Từ</span>
            <input
              type="datetime-local"
              name="time_off_start"
              required
              value={startsAt}
              onChange={(event) => {
                setStartsAt(event.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Đến</span>
            <input
              type="datetime-local"
              name="time_off_end"
              required
              value={endsAt}
              onChange={(event) => {
                setEndsAt(event.target.value);
              }}
            />
          </label>
        </div>
        <label className="field">
          <span>Lý do (không bắt buộc)</span>
          <input
            name="time_off_reason"
            maxLength={200}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
        </label>
        {notice ? <StatusBanner message={notice} /> : null}
        {mutation.error ? <ErrorBanner message={describeError(mutation.error).message} /> : null}
        <button type="submit" className="button button--primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Đang lưu…" : "Ghi ngày nghỉ"}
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

function DoctorsPanel({
  doctors,
  isLoading,
}: {
  doctors: Doctor[];
  isLoading: boolean;
}): ReactNode {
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
      {isLoading ? (
        <p className="loading" role="status">
          Đang tải…
        </p>
      ) : (
        <ul className="doctor-roster">
          {doctors.map((doctor) => (
            <li key={doctor.id} className={doctor.is_active ? undefined : "is-inactive"}>
              <span className="cell-strong">
                {doctorLabel(doctor)} · {doctor.specialty.name}
              </span>
              <span className="cell-meta">
                {doctor.slot_minutes} phút/lượt ·{" "}
                {doctor.has_account ? "có tài khoản" : "chưa có tài khoản"}
                {doctor.is_active ? "" : " · ngừng nhận lịch"}
              </span>
              <span className="cell-meta">{hoursSummary(doctor)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
