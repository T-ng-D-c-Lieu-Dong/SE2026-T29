import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { login, register } from "../api/auth";
import { fetchSpecialties } from "../api/clinic";
import { describeError } from "../api/client";
import { ErrorBanner } from "../components/Banners";
import { UserIcon } from "../components/Icons";
import { PageFrame } from "../components/PageFrame";
import { SpecialtyIcon } from "../components/SpecialtyIcon";
import { useSignedIn } from "../session";
import type { Gender } from "../types";

type Mode = "login" | "register";

const BOOKING_STEPS = [
  {
    title: "Chọn chuyên khoa và bác sĩ",
    detail: "Xem phòng khám và thời gian mỗi lượt khám của từng bác sĩ.",
  },
  {
    title: "Chọn ngày và giờ còn trống",
    detail: "Chỉ hiện những giờ bác sĩ còn nhận, theo giờ Việt Nam.",
  },
  {
    title: "Nhận mã lịch khám",
    detail: "Đọc mã cho lễ tân khi đến. Không đến được thì huỷ lịch trên trang, càng sớm càng tốt.",
  },
];

export function AuthPage(): ReactNode {
  const [mode, setMode] = useState<Mode>("login");

  return (
    <PageFrame
      title="Đặt lịch khám bệnh"
      subtitle="Chọn chuyên khoa, bác sĩ và giờ khám phù hợp. Đặt xong nhận ngay mã lịch để đọc cho lễ tân khi đến khám."
    >
      <main className="container layout layout--auth">
        <BookingIntro />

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
                    ? "Bệnh nhân đăng nhập để đặt và xem lịch. Nhân viên dùng tài khoản do quản trị viên cấp."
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

          {mode === "login" ? <LoginForm /> : <RegisterForm />}
        </section>
      </main>
    </PageFrame>
  );
}

/** How booking goes, and the specialties that take bookings; shown before signing in. */
function BookingIntro(): ReactNode {
  const specialtiesQuery = useQuery({ queryKey: ["specialties"], queryFn: fetchSpecialties });
  const specialties = specialtiesQuery.data ?? [];

  return (
    <section className="panel booking-intro" aria-labelledby="steps-heading">
      <div>
        <h2 id="steps-heading">Đặt lịch khám trong 3 bước</h2>
        <ol className="steps">
          {BOOKING_STEPS.map((step, index) => (
            <li key={step.title} className="steps__item">
              <span className="steps__number" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <p className="steps__title">{step.title}</p>
                <p className="steps__detail">{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {specialties.length > 0 ? (
        <div>
          <h3 id="specialties-heading" className="booking-intro__heading">
            Chuyên khoa đang nhận lịch
          </h3>
          <ul className="specialty-grid" aria-labelledby="specialties-heading">
            {specialties.map((specialty) => (
              <li key={specialty.id} className="specialty-tile">
                <span className="specialty-tile__icon" aria-hidden="true">
                  <SpecialtyIcon code={specialty.code} />
                </span>
                <span>{specialty.name}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function LoginForm(): ReactNode {
  const signedIn = useSignedIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({ mutationFn: login, onSuccess: signedIn });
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

function RegisterForm(): ReactNode {
  const signedIn = useSignedIn();
  const [fullName, setFullName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<Gender>("female");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({ mutationFn: register, onSuccess: signedIn });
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
