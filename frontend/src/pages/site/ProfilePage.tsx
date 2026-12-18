import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { changePassword, updateProfile } from "../../api/auth";
import { describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { LockIcon, UserIcon } from "../../components/Icons";
import { ME_QUERY_KEY } from "../../session";
import { todayInBookingZone } from "../../time";
import type { Account, Gender, PatientProfile, ProfileInput } from "../../types";
import { SiteFrame } from "./SiteFrame";

/** A patient's own page: their details, which they can change but for the sign-in email, and
 * their password. */
export function ProfilePage({ account }: { account: Account }): ReactNode {
  return (
    <SiteFrame
      account={account}
      page="profile"
      title="Hồ sơ của tôi"
      subtitle="Phòng khám dùng các thông tin này để liên hệ và nhận diện bạn khi đến khám."
    >
      <main className="container layout">
        <section className="panel" aria-labelledby="profile-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <UserIcon />
              </span>
              <div>
                <h2 id="profile-heading">Thông tin cá nhân</h2>
                <p className="panel__subtitle">Lịch đã đặt giữ tên lúc đặt</p>
              </div>
            </div>
          </div>
          {account.patient ? (
            <ProfileForm email={account.email} patient={account.patient} />
          ) : (
            <ErrorBanner message="Không tìm thấy hồ sơ bệnh nhân của tài khoản này." />
          )}
        </section>
        <section className="panel" aria-labelledby="password-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <LockIcon />
              </span>
              <div>
                <h2 id="password-heading">Đổi mật khẩu</h2>
                <p className="panel__subtitle">Các thiết bị khác sẽ phải đăng nhập lại</p>
              </div>
            </div>
          </div>
          <PasswordForm />
        </section>
      </main>
    </SiteFrame>
  );
}

/** A phone number as the server keeps it: a leading + and the digits. */
function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  return value.trim().startsWith("+") ? `+${digits}` : digits;
}

function ProfileForm({ email, patient }: { email: string; patient: PatientProfile }): ReactNode {
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState(patient.full_name);
  const [dateOfBirth, setDateOfBirth] = useState(patient.date_of_birth);
  const [gender, setGender] = useState<Gender>(patient.gender);
  const [phone, setPhone] = useState(patient.phone);
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: (account) => {
      // The header and every page read the account from here.
      queryClient.setQueryData(ME_QUERY_KEY, account);
      setNotice("Đã lưu thông tin của bạn.");
    },
  });
  const error = mutation.error ? describeError(mutation.error) : null;

  // Only what differs from the record is sent.
  const changes: ProfileInput = {};
  if (fullName.trim() !== patient.full_name) changes.full_name = fullName.trim();
  if (normalizePhone(phone) !== patient.phone) changes.phone = phone.trim();
  if (dateOfBirth !== patient.date_of_birth) changes.date_of_birth = dateOfBirth;
  if (gender !== patient.gender) changes.gender = gender;
  const changed = Object.keys(changes).length > 0;

  function edited(set: (value: string) => void): (value: string) => void {
    return (value) => {
      setNotice(null);
      set(value);
    };
  }

  return (
    <form
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault();
        setNotice(null);
        mutation.mutate(changes);
      }}
    >
      <label className="field">
        <span>Email đăng nhập</span>
        <input type="email" value={email} readOnly aria-describedby="profile-email-note" />
      </label>
      <p id="profile-email-note" className="form-note">
        Email dùng để đăng nhập nên không đổi được.
      </p>
      <label className="field">
        <span>Họ và tên</span>
        <input
          name="full_name"
          autoComplete="name"
          required
          maxLength={100}
          value={fullName}
          onChange={(event) => {
            edited(setFullName)(event.target.value);
          }}
        />
      </label>
      <div className="field-row">
        <label className="field">
          <span>Ngày sinh</span>
          <input
            type="date"
            name="date_of_birth"
            required
            min="1900-01-01"
            max={todayInBookingZone()}
            value={dateOfBirth}
            onChange={(event) => {
              edited(setDateOfBirth)(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Giới tính</span>
          <select
            name="gender"
            value={gender}
            onChange={(event) => {
              edited((value) => {
                setGender(value as Gender);
              })(event.target.value);
            }}
          >
            <option value="female">Nữ</option>
            <option value="male">Nam</option>
            <option value="other">Khác</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>Số điện thoại</span>
        <input
          type="tel"
          name="phone"
          autoComplete="tel"
          required
          value={phone}
          onChange={(event) => {
            edited(setPhone)(event.target.value);
          }}
        />
      </label>
      {notice ? <StatusBanner message={notice} /> : null}
      {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
      <button
        type="submit"
        className="button button--primary"
        disabled={!changed || mutation.isPending}
      >
        {mutation.isPending ? "Đang lưu…" : "Lưu thay đổi"}
      </button>
    </form>
  );
}

function PasswordForm(): ReactNode {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<ErrorDescription | null>(null);
  const mutation = useMutation({
    mutationFn: changePassword,
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setRepeat("");
      setNotice("Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.");
    },
    onError: (error: unknown) => {
      setProblem(describeError(error));
    },
  });

  return (
    <form
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault();
        setNotice(null);
        if (next !== repeat) {
          setProblem({ message: "Hai lần nhập mật khẩu mới không khớp nhau." });
          return;
        }
        if (next === current) {
          setProblem({ message: "Mật khẩu mới phải khác mật khẩu hiện tại." });
          return;
        }
        setProblem(null);
        mutation.mutate({ current_password: current, new_password: next });
      }}
    >
      <label className="field">
        <span>Mật khẩu hiện tại</span>
        <input
          type="password"
          name="current_password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(event) => {
            setCurrent(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Mật khẩu mới (ít nhất 8 ký tự)</span>
        <input
          type="password"
          name="new_password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          value={next}
          onChange={(event) => {
            setNext(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Nhập lại mật khẩu mới</span>
        <input
          type="password"
          name="repeat_password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          value={repeat}
          onChange={(event) => {
            setRepeat(event.target.value);
          }}
        />
      </label>
      {notice ? <StatusBanner message={notice} /> : null}
      {problem ? <ErrorBanner message={problem.message} traceId={problem.traceId} /> : null}
      <button type="submit" className="button button--primary" disabled={mutation.isPending}>
        {mutation.isPending ? "Đang đổi…" : "Đổi mật khẩu"}
      </button>
    </form>
  );
}
