import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { login, register } from "../../api/auth";
import { describeError } from "../../api/client";
import { ErrorBanner } from "../../components/Banners";
import { UserIcon } from "../../components/Icons";
import { readHold } from "../../bookingHold";
import { goTo } from "../../hashRoute";
import { useSignedIn } from "../../session";
import { formatDate, formatTime } from "../../time";
import type { Account, Gender } from "../../types";
import { hashAfterSignIn, type SitePage } from "./routes";
import { SiteFrame } from "./SiteFrame";

type Mode = "login" | "register";

interface SignInPageProps {
  /** The page the visitor opened: the sign-in page itself, or a patient page that needs it. */
  page: SitePage;
  /** Why this page asks to sign in, when the visitor opened another page. */
  reason?: string;
}

/** Signing in, or a new patient making an account. Once signed in, a patient goes on to the page
 * they wanted (or their visits) and staff to their own page. */
export function SignInPage({ page, reason }: SignInPageProps): ReactNode {
  const [mode, setMode] = useState<Mode>("login");
  const signedIn = useSignedIn();
  const held = readHold();

  function onSignedIn(account: Account): void {
    // The hash first: the next render, for the account, already reads the page to open.
    goTo(hashAfterSignIn(account, page, readHold()?.returnHash ?? null));
    signedIn(account);
  }

  return (
    <SiteFrame
      page={page}
      signingIn
      title="Đăng nhập hoặc tạo tài khoản"
      subtitle={
        reason ??
        (held
          ? `Đăng nhập, hoặc tạo tài khoản nếu bạn chưa có, để đặt giờ khám đã chọn: ${formatTime(held.startsAt)} · ${formatDate(held.startsAt)}.`
          : "Bệnh nhân đăng nhập để đặt và xem lịch khám. Nhân viên dùng tài khoản do quản trị viên cấp.")
      }
    >
      <main className="container layout layout--single layout--narrow">
        <section className="panel auth-panel" aria-labelledby="auth-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <UserIcon />
              </span>
              <div>
                <h2 id="auth-heading">
                  {mode === "login" ? "Đăng nhập" : "Tạo tài khoản bệnh nhân"}
                </h2>
                <p className="panel__subtitle">
                  {mode === "login"
                    ? "Chưa có tài khoản? Chọn Đăng ký để tạo trong một phút."
                    : "Tạo tài khoản để đặt và theo dõi lịch khám của bạn."}
                </p>
              </div>
            </div>
          </div>

          <div className="tabs" role="tablist" aria-label="Đăng nhập hoặc đăng ký">
            <button
              type="button"
              role="tab"
              className="tabs__tab"
              aria-selected={mode === "login"}
              onClick={() => {
                setMode("login");
              }}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              role="tab"
              className="tabs__tab"
              aria-selected={mode === "register"}
              onClick={() => {
                setMode("register");
              }}
            >
              Đăng ký
            </button>
          </div>

          {mode === "login" ? (
            <LoginForm onSignedIn={onSignedIn} />
          ) : (
            <RegisterForm onSignedIn={onSignedIn} />
          )}
        </section>
      </main>
    </SiteFrame>
  );
}

function LoginForm({ onSignedIn }: { onSignedIn: (account: Account) => void }): ReactNode {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({ mutationFn: login, onSuccess: onSignedIn });
  const error = mutation.error ? describeError(mutation.error) : null;

  return (
    <form
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate({ email: email.trim(), password });
      }}
    >
      <label className="field">
        <span>Email</span>
        <input
          type="email"
          name="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Mật khẩu</span>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
      </label>
      {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
      <button type="submit" className="button button--primary" disabled={mutation.isPending}>
        {mutation.isPending ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
    </form>
  );
}

function RegisterForm({ onSignedIn }: { onSignedIn: (account: Account) => void }): ReactNode {
  const [fullName, setFullName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<Gender>("female");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({ mutationFn: register, onSuccess: onSignedIn });
  const error = mutation.error ? describeError(mutation.error) : null;

  return (
    <form
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate({
          full_name: fullName.trim(),
          date_of_birth: dateOfBirth,
          gender,
          phone: phone.trim(),
          email: email.trim(),
          password,
        });
      }}
    >
      <label className="field">
        <span>Họ và tên</span>
        <input
          name="full_name"
          autoComplete="name"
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
          <span>Ngày sinh</span>
          <input
            type="date"
            name="date_of_birth"
            required
            value={dateOfBirth}
            onChange={(event) => {
              setDateOfBirth(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Giới tính</span>
          <select
            name="gender"
            value={gender}
            onChange={(event) => {
              setGender(event.target.value as Gender);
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
            setPhone(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Email</span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
      </label>
      <label className="field">
        <span>Mật khẩu (ít nhất 8 ký tự)</span>
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
      </label>
      <p className="form-note">
        Thông tin chỉ dùng để phòng khám liên hệ và nhận diện bạn khi đến khám.
      </p>
      {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
      <button type="submit" className="button button--primary" disabled={mutation.isPending}>
        {mutation.isPending ? "Đang tạo tài khoản…" : "Tạo tài khoản"}
      </button>
    </form>
  );
}
