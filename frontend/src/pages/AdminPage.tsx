import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addTimeOff,
  createDoctor,
  createSpecialty,
  createStaff,
  fetchAdminSpecialties,
  fetchAllDoctors,
  fetchStaff,
} from "../api/clinic";
import { describeError } from "../api/client";
import { ErrorBanner, StatusBanner } from "../components/Banners";
import {
  CalendarIcon,
  ClipboardListIcon,
  StethoscopeIcon,
  TagIcon,
  UserIcon,
} from "../components/Icons";
import { PageFrame } from "../components/PageFrame";
import { doctorLabel, ROLE_LABELS, specialtyCode, WEEKDAY_LABELS } from "../labels";
import { clinicTimeToIso } from "../time";
import type { Account, Doctor, NewStaffRole, Specialty } from "../types";

/** The clinic's hours every new doctor gets: DEFAULT_WORKING_HOURS on the server. */
const DEFAULT_HOURS_NOTE =
  "Lịch làm việc mặc định: T2–T6 07:30–11:30 và 13:30–16:30, T7 07:30–11:30.";

/** Doctors, each added together with the account they sign in with to receive their visits;
 * specialties; reception and administrator accounts; doctors' time off and the doctor list.
 * A new doctor gets the clinic's default hours, which only the admin API changes. */
export function AdminPage({ account }: { account: Account }): ReactNode {
  const doctorsQuery = useQuery({ queryKey: ["admin-doctors"], queryFn: fetchAllDoctors });
  const specialtiesQuery = useQuery({
    queryKey: ["admin-specialties"],
    queryFn: fetchAdminSpecialties,
  });
  const doctors = doctorsQuery.data ?? [];
  const specialties = specialtiesQuery.data ?? [];

  return (
    <PageFrame
      title="Quản trị phòng khám"
      subtitle="Thêm bác sĩ kèm tài khoản, quản lý chuyên khoa, tài khoản nhân viên và ngày nghỉ của bác sĩ."
      account={account}
    >
      <main className="container layout">
        <div className="side-column">
          <DoctorCreatePanel specialties={specialties} />
          <StaffPanel />
        </div>
        <div className="side-column">
          <SpecialtiesPanel specialties={specialties} isLoading={specialtiesQuery.isPending} />
          <TimeOffPanel doctors={doctors} />
          <DoctorsPanel doctors={doctors} isLoading={doctorsQuery.isPending} />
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
          <p className="form-note">Chưa có chuyên khoa nào: hãy thêm ở mục “Chuyên khoa” trước.</p>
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

function StaffPanel(): ReactNode {
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<NewStaffRole>("receptionist");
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
      void queryClient.invalidateQueries({ queryKey: ["staff"] });
    },
    onError: () => {
      setNotice(null);
    },
  });

  return (
    <section className="panel" aria-labelledby="staff-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <UserIcon />
          </span>
          <div>
            <h2 id="staff-heading">Tài khoản nhân viên</h2>
            <p className="panel__subtitle">
              Lễ tân và quản trị. Tài khoản bác sĩ được tạo ở mục “Thêm bác sĩ”
            </p>
          </div>
        </div>
      </div>

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate({ full_name: fullName.trim(), email: email.trim(), role, password });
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
            maxLength={254}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Vai trò</span>
          <select
            name="staff_role"
            value={role}
            onChange={(event) => {
              setRole(event.target.value as NewStaffRole);
            }}
          >
            <option value="receptionist">Lễ tân</option>
            <option value="admin">Quản trị</option>
          </select>
        </label>
        <label className="field">
          <span>Mật khẩu ban đầu (ít nhất 8 ký tự)</span>
          <input
            type="password"
            name="staff_password"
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

function SpecialtiesPanel({
  specialties,
  isLoading,
}: {
  specialties: Specialty[];
  isLoading: boolean;
}): ReactNode {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  // The code follows the name until someone types a code of their own.
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const code = typedCode ?? specialtyCode(name);
  const mutation = useMutation({
    mutationFn: createSpecialty,
    onSuccess: (specialty) => {
      setNotice(`Đã thêm chuyên khoa ${specialty.name}.`);
      setName("");
      setTypedCode(null);
      setDescription("");
      void queryClient.invalidateQueries({ queryKey: ["admin-specialties"] });
    },
    onError: () => {
      setNotice(null);
    },
  });

  return (
    <section className="panel" aria-labelledby="specialties-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <TagIcon />
          </span>
          <div>
            <h2 id="specialties-heading">Chuyên khoa</h2>
            <p className="panel__subtitle">{specialties.length} chuyên khoa</p>
          </div>
        </div>
      </div>

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate({ code, name: name.trim(), description: optionalText(description) });
        }}
      >
        <div className="field-row">
          <label className="field">
            <span>Tên chuyên khoa</span>
            <input
              name="specialty_name"
              required
              maxLength={100}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Mã chuyên khoa</span>
            <input
              name="specialty_code"
              required
              pattern="[a-z0-9\-]{2,40}"
              title="Chữ thường không dấu, số và dấu gạch ngang, 2–40 ký tự"
              value={code}
              onChange={(event) => {
                setTypedCode(event.target.value);
              }}
            />
          </label>
        </div>
        <label className="field">
          <span>Mô tả (không bắt buộc)</span>
          <input
            name="specialty_description"
            maxLength={500}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </label>
        {notice ? <StatusBanner message={notice} /> : null}
        {mutation.error ? <ErrorBanner message={describeError(mutation.error).message} /> : null}
        <button type="submit" className="button button--primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Đang lưu…" : "Thêm chuyên khoa"}
        </button>
      </form>

      {isLoading ? (
        <p className="loading" role="status">
          Đang tải…
        </p>
      ) : (
        <ul className="doctor-roster" aria-label="Các chuyên khoa">
          {specialties.map((specialty) => (
            <li key={specialty.id} className={specialty.is_active ? undefined : "is-inactive"}>
              <span className="cell-strong">{specialty.name}</span>
              <span className="cell-meta">
                {specialty.code}
                {specialty.is_active ? "" : " · đang ẩn"}
              </span>
            </li>
          ))}
        </ul>
      )}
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
