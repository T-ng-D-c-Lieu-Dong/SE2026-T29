import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { changePassword, updateMe } from "../../api/auth";
import { describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { UserIcon } from "../../components/Icons";
import { PageFrame } from "../../components/PageFrame";
import { ROLE_LABELS } from "../../labels";
import type { Account, Gender } from "../../types";
import { DoctorLayout } from "../doctor/DoctorLayout";
import { SiteFrame } from "./SiteFrame";

export function ProfilePage({ account }: { account: Account }): ReactNode {
  const queryClient = useQueryClient();
  const patient = account.patient;
  const isPatient = account.role === "patient";

  const [fullName, setFullName] = useState(patient?.full_name ?? account.full_name);
  const [phone, setPhone] = useState(patient?.phone ?? "");
  const [dateOfBirth, setDateOfBirth] = useState(patient?.date_of_birth ?? "");
  const [gender, setGender] = useState<Gender>(patient?.gender ?? "other");
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<ErrorDescription | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const profileMutation = useMutation({
    mutationFn: updateMe,
    onSuccess: (updated) => {
      queryClient.setQueryData(["me"], updated);
      setProfileError(null);
      setProfileNotice("Đã cập nhật thông tin cá nhân.");
    },
    onError: (error: unknown) => {
      setProfileNotice(null);
      setProfileError(describeError(error));
    },
  });

  const passwordMutation = useMutation({
    mutationFn: changePassword,
    onSuccess: () => {
      setPasswordError(null);
      setPasswordNotice("Đã đổi mật khẩu thành công.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    },
    onError: (error: unknown) => {
      setPasswordNotice(null);
      setPasswordError(describeError(error).message);
    },
  });

  const content = (
    <main className="container layout">
      <section className="panel" aria-labelledby="profile-info-heading">
        <div className="panel__header">
          <div className="panel__title">
            <span className="panel__icon" aria-hidden="true">
              <UserIcon />
            </span>
            <div>
              <h2 id="profile-info-heading">
                {isPatient ? "Thông tin bệnh nhân" : "Thông tin tài khoản"}
              </h2>
              <p className="panel__subtitle">
                Email: {account.email} · Vai trò: {ROLE_LABELS[account.role]}
              </p>
            </div>
          </div>
        </div>

        <form
          className="booking-form"
          onSubmit={(event) => {
            event.preventDefault();
            setProfileNotice(null);
            setProfileError(null);
            profileMutation.mutate({
              full_name: fullName.trim(),
              ...(isPatient
                ? {
                    phone: phone.trim(),
                    ...(dateOfBirth ? { date_of_birth: dateOfBirth } : {}),
                    gender,
                  }
                : {}),
            });
          }}
        >
          <label className="field">
            <span>Họ và tên</span>
            <input
              type="text"
              required
              maxLength={100}
              value={fullName}
              onChange={(event) => {
                setFullName(event.target.value);
              }}
            />
          </label>
          {isPatient ? (
            <>
              <label className="field">
                <span>Số điện thoại</span>
                <input
                  type="tel"
                  required
                  maxLength={20}
                  value={phone}
                  onChange={(event) => {
                    setPhone(event.target.value);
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
                    onChange={(event) => {
                      setDateOfBirth(event.target.value);
                    }}
                  />
                </label>
                <label className="field">
                  <span>Giới tính</span>
                  <select
                    value={gender}
                    onChange={(event) => {
                      setGender(event.target.value as Gender);
                    }}
                  >
                    <option value="male">Nam</option>
                    <option value="female">Nữ</option>
                    <option value="other">Khác</option>
                  </select>
                </label>
              </div>
            </>
          ) : null}

          {account.role === "doctor" && account.doctor ? (
            <dl className="detail-grid">
              <div>
                <dt>Chuyên khoa</dt>
                <dd>{account.doctor.specialty_name}</dd>
              </div>
              <div>
                <dt>Phòng khám</dt>
                <dd>{account.doctor.room ?? "Chưa phân phòng"}</dd>
              </div>
            </dl>
          ) : null}

          <button
            type="submit"
            className="button button--primary"
            disabled={profileMutation.isPending}
          >
            {profileMutation.isPending ? "Đang lưu…" : "Lưu thông tin"}
          </button>
        </form>

        <div className="feedback">
          {profileNotice ? <StatusBanner message={profileNotice} /> : null}
          {profileError ? (
            <ErrorBanner message={profileError.message} traceId={profileError.traceId} />
          ) : null}
        </div>
      </section>

      <section className="panel" aria-labelledby="password-heading">
        <div className="panel__header">
          <div className="panel__title">
            <div>
              <h2 id="password-heading">Đổi mật khẩu</h2>
              <p className="panel__subtitle">Mật khẩu mới tối thiểu 8 ký tự</p>
            </div>
          </div>
        </div>

        <form
          className="booking-form"
          onSubmit={(event) => {
            event.preventDefault();
            setPasswordNotice(null);
            setPasswordError(null);
            if (newPassword.length < 8) {
              setPasswordError("Mật khẩu mới phải có ít nhất 8 ký tự.");
              return;
            }
            if (newPassword !== confirmPassword) {
              setPasswordError("Xác nhận mật khẩu mới không khớp.");
              return;
            }
            passwordMutation.mutate({
              current_password: currentPassword,
              new_password: newPassword,
            });
          }}
        >
          <label className="field">
            <span>Mật khẩu hiện tại</span>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(event) => {
                setCurrentPassword(event.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Mật khẩu mới</span>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Nhập lại mật khẩu mới</span>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
              }}
            />
          </label>
          <button
            type="submit"
            className="button button--primary"
            disabled={passwordMutation.isPending}
          >
            {passwordMutation.isPending ? "Đang cập nhật…" : "Đổi mật khẩu"}
          </button>
        </form>

        <div className="feedback">
          {passwordNotice ? <StatusBanner message={passwordNotice} /> : null}
          {passwordError ? <ErrorBanner message={passwordError} /> : null}
        </div>
      </section>
    </main>
  );

  if (account.role === "doctor") {
    return (
      <DoctorLayout
        account={account}
        section="profile"
        title="Hồ sơ cá nhân"
        subtitle="Thông tin bác sĩ và bảo mật tài khoản"
      >
        {content}
      </DoctorLayout>
    );
  }

  if (account.role === "receptionist" || account.role === "admin") {
    return (
      <PageFrame
        title="Hồ sơ cá nhân"
        subtitle="Cập nhật thông tin tài khoản và đổi mật khẩu."
        account={account}
        nav={[
          { href: "#/", label: "Trang làm việc", current: false },
          { href: "#/ho-so", label: "Hồ sơ", current: true },
        ]}
      >
        {content}
      </PageFrame>
    );
  }

  return (
    <SiteFrame
      account={account}
      page="profile"
      title="Hồ sơ cá nhân"
      subtitle="Cập nhật thông tin liên hệ và bảo mật tài khoản của bạn."
    >
      {content}
    </SiteFrame>
  );
}
