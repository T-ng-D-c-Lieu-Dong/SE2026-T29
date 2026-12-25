import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { login, register } from "../api/auth";
import { describeError } from "../api/client";
import { useSignedIn } from "../session";
import type { Account, Gender } from "../types";
import { ErrorBanner } from "./Banners";
import { ClockIcon } from "./Icons";

interface InlineAuthModalProps {
  open: boolean;
  slotSummary: string;
  onAuthenticated: (account: Account) => void;
  onClose: () => void;
}

/** In-checkout sign-in / quick sign-up modal so guests never lose their held slot. */
export function InlineAuthModal({
  open,
  slotSummary,
  onAuthenticated,
  onClose,
}: InlineAuthModalProps): ReactNode {
  const [mode, setMode] = useState<"login" | "register">("login");
  const signedIn = useSignedIn();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<Gender>("female");
  const [phone, setPhone] = useState("");

  function handleSuccess(account: Account): void {
    signedIn(account);
    onAuthenticated(account);
  }

  const loginMutation = useMutation({ mutationFn: login, onSuccess: handleSuccess });
  const registerMutation = useMutation({ mutationFn: register, onSuccess: handleSuccess });

  if (!open) return null;

  const activeError =
    mode === "login"
      ? loginMutation.error
        ? describeError(loginMutation.error)
        : null
      : registerMutation.error
        ? describeError(registerMutation.error)
        : null;

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog dialog--auth"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inline-auth-title"
      >
        <div className="dialog__head">
          <div>
            <h2 id="inline-auth-title">Đăng nhập để hoàn tất đặt lịch</h2>
            <p className="dialog__sub">
              Khung giờ bạn chọn vẫn đang được giữ chỗ trong lúc xác thực.
            </p>
          </div>
          <button
            type="button"
            className="button button--ghost button--sm"
            onClick={onClose}
            aria-label="Đóng"
          >
            Đóng
          </button>
        </div>

        <div className="inline-auth__slot-bar">
          <ClockIcon />
          <span>{slotSummary}</span>
        </div>

        <div className="tabs" role="tablist" aria-label="Đăng nhập hoặc đăng ký nhanh">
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
            Đăng ký nhanh
          </button>
        </div>

        {mode === "login" ? (
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              loginMutation.mutate({ email: email.trim(), password });
            }}
          >
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Mật khẩu</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                }}
              />
            </label>
            {activeError ? (
              <ErrorBanner message={activeError.message} traceId={activeError.traceId} />
            ) : null}
            <button
              type="submit"
              className="button button--primary"
              disabled={loginMutation.isPending}
            >
              {loginMutation.isPending ? "Đang đăng nhập…" : "Đăng nhập & Xác nhận đặt lịch"}
            </button>
          </form>
        ) : (
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              registerMutation.mutate({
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
                required
                maxLength={100}
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                }}
              />
            </label>
            <div className="field-row">
              <label className="field">
                <span>Ngày sinh</span>
                <input
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => {
                    setDateOfBirth(e.target.value);
                  }}
                />
              </label>
              <label className="field">
                <span>Giới tính</span>
                <select
                  value={gender}
                  onChange={(e) => {
                    setGender(e.target.value as Gender);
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
                required
                placeholder="0912345678"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Mật khẩu (ít nhất 8 ký tự)</span>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                }}
              />
            </label>
            {activeError ? (
              <ErrorBanner message={activeError.message} traceId={activeError.traceId} />
            ) : null}
            <button
              type="submit"
              className="button button--primary"
              disabled={registerMutation.isPending}
            >
              {registerMutation.isPending ? "Đang tạo tài khoản…" : "Tạo tài khoản & Đặt lịch"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
