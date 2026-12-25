import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createDoctor,
  fetchAdminSpecialties,
  fetchAllDoctors,
  fetchRooms,
  fetchStaff,
  removeDoctor,
  updateDoctor,
} from "../../api/clinic";
import { ApiError, describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FormDialog } from "../../components/FormDialog";
import { ClipboardListIcon, StethoscopeIcon } from "../../components/Icons";
import { doctorLabel, roomLabel, searchKey, WEEKDAY_LABELS } from "../../labels";
import type {
  Doctor,
  DoctorRemoved,
  DoctorUpdate,
  Room,
  Specialty,
  StaffMember,
} from "../../types";

/** The clinic's hours every new doctor gets: DEFAULT_WORKING_HOURS on the server. */
const DEFAULT_HOURS_NOTE =
  "Lịch làm việc mặc định: T2–T6 07:30–11:30 và 13:30–16:30, T7 07:30–11:30.";

/** Doctors, each added together with the account they sign in with to receive their visits,
 * and the doctor list, where a doctor is found, edited or removed. A new doctor gets the
 * clinic's default hours. Specialties come with the database (migration 20261213_0005). */
export function DoctorsSection(): ReactNode {
  const doctorsQuery = useQuery({ queryKey: ["admin-doctors"], queryFn: fetchAllDoctors });
  const specialtiesQuery = useQuery({
    queryKey: ["admin-specialties"],
    queryFn: fetchAdminSpecialties,
  });
  const staffQuery = useQuery({ queryKey: ["staff"], queryFn: fetchStaff });
  const roomsQuery = useQuery({ queryKey: ["admin-rooms"], queryFn: fetchRooms });
  const specialties = specialtiesQuery.data ?? [];
  const rooms = roomsQuery.data ?? [];

  return (
    <div className="admin-columns">
      <DoctorCreatePanel specialties={specialties} rooms={rooms} />
      <DoctorsPanel
        doctors={doctorsQuery.data ?? []}
        specialties={specialties}
        rooms={rooms}
        accounts={staffQuery.data ?? []}
        isLoading={doctorsQuery.isPending}
      />
    </div>
  );
}

function optionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** The room a doctor sees patients in: an open room, or the doctor's own even if closed. Rooms
 * are added in the Phòng khám section. */
function RoomSelect({
  rooms,
  value,
  current,
  onChange,
  name,
}: {
  rooms: Room[];
  value: string;
  current?: string | null;
  onChange: (roomId: string) => void;
  name?: string;
}): ReactNode {
  const choices = rooms.filter((room) => room.is_active || room.id === current);
  return (
    <select
      name={name}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    >
      <option value="">— Chưa có phòng —</option>
      {choices.map((room) => (
        <option key={room.id} value={room.id}>
          {roomLabel(room)}
          {room.is_active ? "" : " (đã đóng)"}
        </option>
      ))}
    </select>
  );
}

/** Specialties a doctor can be given: the open ones, and the doctor's own even if hidden. */
function specialtyChoices(specialties: Specialty[], current?: string): Specialty[] {
  return specialties.filter((specialty) => specialty.is_active || specialty.id === current);
}

function DoctorCreatePanel({
  specialties,
  rooms,
}: {
  specialties: Specialty[];
  rooms: Room[];
}): ReactNode {
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [title, setTitle] = useState("");
  const [roomId, setRoomId] = useState("");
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
      setRoomId("");
      setEmail("");
      setPassword("");
      void queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
      void queryClient.invalidateQueries({ queryKey: ["staff"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-rooms"] });
    },
    onError: () => {
      setNotice(null);
    },
  });
  const activeSpecialties = specialtyChoices(specialties);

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
            room_id: roomId || null,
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
            <RoomSelect name="doctor_room" rooms={rooms} value={roomId} onChange={setRoomId} />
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

/** What removing a doctor did, in a sentence or two. */
function removalSummary(doctor: Doctor, removed: DoctorRemoved): string {
  const done = `Đã xoá bác sĩ ${doctorLabel(doctor)}.`;
  return removed.cancelled_visits === 0
    ? done
    : `${done} Đã huỷ ${removed.cancelled_visits} lịch khám sắp tới.`;
}

function DoctorsPanel({
  doctors,
  specialties,
  rooms,
  accounts,
  isLoading,
}: {
  doctors: Doctor[];
  specialties: Specialty[];
  rooms: Room[];
  accounts: StaffMember[];
  isLoading: boolean;
}): ReactNode {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [specialtyFilter, setSpecialtyFilter] = useState("");
  const [editing, setEditing] = useState<Doctor | null>(null);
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
    void queryClient.invalidateQueries({ queryKey: ["admin-rooms"] });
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

  const needle = searchKey(query.trim());
  const shown = doctors.filter((doctor) => {
    if (specialtyFilter !== "" && doctor.specialty.id !== specialtyFilter) {
      return false;
    }
    if (needle === "") {
      return true;
    }
    const email = accountOf.get(doctor.id)?.email ?? "";
    return searchKey(`${doctorLabel(doctor)} ${doctor.room ?? ""} ${email}`).includes(needle);
  });
  const listedSpecialties = specialties.filter((specialty) =>
    doctors.some((doctor) => doctor.specialty.id === specialty.id),
  );

  return (
    <section className="panel" aria-labelledby="doctors-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <ClipboardListIcon />
          </span>
          <div>
            <h2 id="doctors-heading">Bác sĩ và lịch làm việc</h2>
            <p className="panel__subtitle">
              {shown.length === doctors.length
                ? `${doctors.length} bác sĩ`
                : `${shown.length} trên ${doctors.length} bác sĩ`}
            </p>
          </div>
        </div>
      </div>
      <div className="list-toolbar">
        <label className="field">
          <span className="sr-only">Tìm bác sĩ</span>
          <input
            type="search"
            placeholder="Tìm theo tên, phòng hoặc email"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span className="sr-only">Lọc theo chuyên khoa</span>
          <select
            value={specialtyFilter}
            onChange={(event) => {
              setSpecialtyFilter(event.target.value);
            }}
          >
            <option value="">Mọi chuyên khoa</option>
            {listedSpecialties.map((specialty) => (
              <option key={specialty.id} value={specialty.id}>
                {specialty.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {notice ? <StatusBanner message={notice} /> : null}
      {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
      {isLoading ? (
        <p className="loading" role="status">
          Đang tải…
        </p>
      ) : shown.length === 0 ? (
        <p className="form-note">
          {doctors.length === 0 ? "Chưa có bác sĩ nào." : "Không có bác sĩ nào khớp."}
        </p>
      ) : (
        <ul className="doctor-roster">
          {shown.map((doctor) => (
            <li key={doctor.id} className={doctor.is_active ? undefined : "is-inactive"}>
              <div className="doctor-roster__info">
                <span className="cell-strong">
                  {doctorLabel(doctor)} · {doctor.specialty.name}
                </span>
                <span className="cell-meta">
                  {doctor.room ? `${doctor.room} · ` : ""}
                  {doctor.slot_minutes} phút/lượt · {loginSummary(doctor, accountOf.get(doctor.id))}
                  {doctor.is_active ? "" : " · ngừng nhận lịch"}
                </span>
                <span className="cell-meta">{hoursSummary(doctor)}</span>
              </div>
              <div className="doctor-roster__actions">
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  aria-label={`Sửa bác sĩ ${doctorLabel(doctor)}`}
                  onClick={() => {
                    setNotice(null);
                    setError(null);
                    setEditing(doctor);
                  }}
                >
                  Sửa
                </button>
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
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <DoctorEditDialog
          key={editing.id}
          doctor={editing}
          specialties={specialtyChoices(specialties, editing.specialty.id)}
          rooms={rooms}
          onDone={(updated) => {
            setEditing(null);
            setNotice(`Đã cập nhật bác sĩ ${doctorLabel(updated)}.`);
            refresh();
          }}
          onCancel={() => {
            setEditing(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={target !== null}
        title={`Xoá bác sĩ ${target ? doctorLabel(target) : ""}?`}
        description="Bác sĩ và tài khoản đăng nhập sẽ bị xoá. Các lịch khám sắp tới của bác sĩ sẽ bị huỷ."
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

/** Only the fields that changed, so an edit never rewrites what it did not touch. */
function changesOf(
  doctor: Doctor,
  next: {
    full_name: string;
    title: string | null;
    room_id: string | null;
    specialty_id: string;
    slot_minutes: number;
    consultation_fee: number;
    experience_years: number | null;
    bio: string | null;
    languages: string | null;
    accepts_insurance: boolean;
  },
): DoctorUpdate {
  const changes: DoctorUpdate = {};
  if (next.full_name !== doctor.full_name) changes.full_name = next.full_name;
  if (next.title !== doctor.title) changes.title = next.title;
  if (next.room_id !== doctor.room_id) changes.room_id = next.room_id;
  if (next.specialty_id !== doctor.specialty.id) changes.specialty_id = next.specialty_id;
  if (next.slot_minutes !== doctor.slot_minutes) changes.slot_minutes = next.slot_minutes;
  if (next.consultation_fee !== (doctor.consultation_fee ?? 250000)) {
    changes.consultation_fee = next.consultation_fee;
  }
  if (next.experience_years !== (doctor.experience_years ?? null)) {
    changes.experience_years = next.experience_years;
  }
  if (next.bio !== (doctor.bio ?? null)) changes.bio = next.bio;
  if (next.languages !== (doctor.languages ?? null)) changes.languages = next.languages;
  if (next.accepts_insurance !== (doctor.accepts_insurance ?? true)) {
    changes.accepts_insurance = next.accepts_insurance;
  }
  return changes;
}

function DoctorEditDialog({
  doctor,
  specialties,
  rooms,
  onDone,
  onCancel,
}: {
  doctor: Doctor;
  specialties: Specialty[];
  rooms: Room[];
  onDone: (doctor: Doctor) => void;
  onCancel: () => void;
}): ReactNode {
  const [fullName, setFullName] = useState(doctor.full_name);
  const [title, setTitle] = useState(doctor.title ?? "");
  const [roomId, setRoomId] = useState(doctor.room_id ?? "");
  const [specialtyId, setSpecialtyId] = useState(doctor.specialty.id);
  const [slotMinutes, setSlotMinutes] = useState(String(doctor.slot_minutes));
  const [fee, setFee] = useState(String(doctor.consultation_fee ?? 250000));
  const [experienceYears, setExperienceYears] = useState(
    doctor.experience_years !== undefined && doctor.experience_years !== null
      ? String(doctor.experience_years)
      : "",
  );
  const [languages, setLanguages] = useState(doctor.languages ?? "");
  const [bio, setBio] = useState(doctor.bio ?? "");
  const [acceptsInsurance, setAcceptsInsurance] = useState(doctor.accepts_insurance ?? true);
  const mutation = useMutation({
    mutationFn: (changes: DoctorUpdate) => updateDoctor(doctor.id, changes),
    onSuccess: onDone,
  });

  return (
    <FormDialog
      open
      title={`Sửa bác sĩ ${doctorLabel(doctor)}`}
      submitLabel="Lưu"
      pendingLabel="Đang lưu…"
      isPending={mutation.isPending}
      error={mutation.error ? describeError(mutation.error) : null}
      onCancel={onCancel}
      onSubmit={() => {
        const changes = changesOf(doctor, {
          full_name: fullName.trim(),
          title: optionalText(title),
          room_id: roomId || null,
          specialty_id: specialtyId,
          slot_minutes: Number(slotMinutes),
          consultation_fee: Math.max(0, Number(fee) || 0),
          experience_years: experienceYears.trim() === "" ? null : Number(experienceYears),
          bio: optionalText(bio),
          languages: optionalText(languages),
          accepts_insurance: acceptsInsurance,
        });
        if (Object.keys(changes).length === 0) {
          onCancel();
          return;
        }
        mutation.mutate(changes);
      }}
    >
      <label className="field">
        <span>Họ và tên</span>
        <input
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
          <span>Học hàm, học vị</span>
          <input
            maxLength={60}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Phòng khám</span>
          <RoomSelect rooms={rooms} value={roomId} current={doctor.room_id} onChange={setRoomId} />
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>Chuyên khoa</span>
          <select
            required
            value={specialtyId}
            onChange={(event) => {
              setSpecialtyId(event.target.value);
            }}
          >
            {specialties.map((specialty) => (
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
      <div className="field-row">
        <label className="field">
          <span>Giá khám (VNĐ)</span>
          <input
            type="number"
            min={0}
            step={10000}
            value={fee}
            onChange={(event) => {
              setFee(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Số năm kinh nghiệm</span>
          <input
            type="number"
            min={0}
            max={80}
            value={experienceYears}
            onChange={(event) => {
              setExperienceYears(event.target.value);
            }}
          />
        </label>
      </div>
      <label className="field">
        <span>Ngôn ngữ</span>
        <input
          maxLength={120}
          placeholder="Tiếng Việt, Tiếng Anh"
          value={languages}
          onChange={(event) => {
            setLanguages(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Giới thiệu chuyên môn</span>
        <textarea
          rows={3}
          maxLength={2000}
          placeholder="Thế mạnh chuyên khoa, kinh nghiệm công tác…"
          value={bio}
          onChange={(event) => {
            setBio(event.target.value);
          }}
        />
      </label>
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={acceptsInsurance}
          onChange={(event) => {
            setAcceptsInsurance(event.target.checked);
          }}
        />
        <span>Hỗ trợ Bảo hiểm y tế (BHYT)</span>
      </label>
    </FormDialog>
  );
}
