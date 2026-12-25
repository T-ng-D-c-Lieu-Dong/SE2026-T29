import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { changePassword, updateMe } from "../../api/auth";
import { describeError, type ErrorDescription } from "../../api/client";
import {
  cancelWaitlist,
  createFamilyMember,
  deleteFamilyMember,
  fetchFamilyMembers,
  fetchWaitlist,
} from "../../api/patientExperience";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { CalendarIcon, UserIcon } from "../../components/Icons";
import { PageFrame } from "../../components/PageFrame";
import {
  doctorLabel,
  GENDER_LABELS,
  RELATIONSHIP_LABELS,
  ROLE_LABELS,
  WAITLIST_PERIOD_LABELS,
} from "../../labels";
import { formatDate } from "../../time";
import type { Account, FamilyRelationship, Gender } from "../../types";
import { DoctorLayout } from "../doctor/DoctorLayout";
import { doctorDetailHref } from "./routes";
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

  // Family member form state
  const [relName, setRelName] = useState("");
  const [relDob, setRelDob] = useState("");
  const [relGender, setRelGender] = useState<Gender>("female");
  const [relPhone, setRelPhone] = useState("");
  const [relRelation, setRelRelation] = useState<FamilyRelationship>("parent");
  const [relAllergies, setRelAllergies] = useState("");
  const [relConditions, setRelConditions] = useState("");
  const [familyNotice, setFamilyNotice] = useState<string | null>(null);
  const [familyError, setFamilyError] = useState<string | null>(null);

  const familyQuery = useQuery({
    queryKey: ["family-members"],
    queryFn: fetchFamilyMembers,
    enabled: isPatient,
    retry: 0,
  });

  const waitlistQuery = useQuery({
    queryKey: ["waitlist"],
    queryFn: fetchWaitlist,
    enabled: isPatient,
    retry: 0,
  });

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

  const addFamilyMutation = useMutation({
    mutationFn: createFamilyMember,
    onSuccess: (created) => {
      setFamilyError(null);
      setFamilyNotice(`Đã thêm hồ sơ người thân ${created.full_name}.`);
      setRelName("");
      setRelDob("");
      setRelPhone("");
      setRelAllergies("");
      setRelConditions("");
      void queryClient.invalidateQueries({ queryKey: ["family-members"] });
    },
    onError: (error: unknown) => {
      setFamilyNotice(null);
      setFamilyError(describeError(error).message);
    },
  });

  const removeFamilyMutation = useMutation({
    mutationFn: deleteFamilyMember,
    onSuccess: () => {
      setFamilyError(null);
      setFamilyNotice("Đã xoá hồ sơ khỏi danh sách người thân.");
      void queryClient.invalidateQueries({ queryKey: ["family-members"] });
    },
    onError: (error: unknown) => {
      setFamilyError(describeError(error).message);
    },
  });

  const cancelWaitlistMutation = useMutation({
    mutationFn: cancelWaitlist,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["waitlist"] });
    },
  });

  const familyMembers = familyQuery.data ?? [];
  const waitlistItems = waitlistQuery.data ?? [];

  const content = (
    <main className="container profile-stack">
      <div className="layout">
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
                <p className="panel__subtitle">
                  Mật khẩu mới tối thiểu 8 ký tự · Các thiết bị khác sẽ tự động đăng xuất
                </p>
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
      </div>

      {isPatient ? (
        <div className="layout">
          <section className="panel" aria-labelledby="family-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <UserIcon />
                </span>
                <div>
                  <h2 id="family-heading">Hồ sơ người thân</h2>
                  <p className="panel__subtitle">
                    Lưu hồ sơ bố mẹ, con cái để đặt khám hộ nhanh mà tách riêng bệnh án
                  </p>
                </div>
              </div>
            </div>

            {familyMembers.length > 0 ? (
              <ul className="family-list" aria-label="Danh sách người thân">
                {familyMembers.map((member) => (
                  <li key={member.id} className="family-card">
                    <div>
                      <p className="family-card__name">
                        <strong>{member.full_name}</strong>
                        <span className="trust-pill trust-pill--room">
                          {RELATIONSHIP_LABELS[member.relationship]}
                        </span>
                      </p>
                      <p className="family-card__meta">
                        {GENDER_LABELS[member.gender]} · Sinh{" "}
                        {formatDate(`${member.date_of_birth}T00:00:00+07:00`)} · SĐT {member.phone}
                      </p>
                      {member.allergies || member.chronic_conditions ? (
                        <p className="family-card__clinical">
                          {member.allergies ? `Dị ứng: ${member.allergies}` : ""}
                          {member.allergies && member.chronic_conditions ? " · " : ""}
                          {member.chronic_conditions
                            ? `Bệnh nền: ${member.chronic_conditions}`
                            : ""}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="button button--danger-ghost button--sm"
                      disabled={removeFamilyMutation.isPending}
                      onClick={() => {
                        removeFamilyMutation.mutate(member.id);
                      }}
                    >
                      Xoá
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty__hint">Chưa có hồ sơ người thân nào được lưu.</p>
            )}

            <form
              className="stack-form family-add-form"
              onSubmit={(event) => {
                event.preventDefault();
                setFamilyNotice(null);
                setFamilyError(null);
                addFamilyMutation.mutate({
                  full_name: relName.trim(),
                  date_of_birth: relDob,
                  gender: relGender,
                  phone: relPhone.trim(),
                  relationship: relRelation,
                  allergies: relAllergies.trim() || null,
                  chronic_conditions: relConditions.trim() || null,
                });
              }}
            >
              <h3>Thêm hồ sơ người thân mới</h3>
              <div className="field-row">
                <label className="field">
                  <span>Họ và tên người thân</span>
                  <input
                    required
                    maxLength={100}
                    placeholder="Ví dụ: Trần Văn Bố"
                    value={relName}
                    onChange={(e) => {
                      setRelName(e.target.value);
                    }}
                  />
                </label>
                <label className="field">
                  <span>Mối quan hệ</span>
                  <select
                    value={relRelation}
                    onChange={(e) => {
                      setRelRelation(e.target.value as FamilyRelationship);
                    }}
                  >
                    <option value="parent">Bố / Mẹ</option>
                    <option value="child">Con cái</option>
                    <option value="spouse">Vợ / Chồng</option>
                    <option value="sibling">Anh / Chị / Em</option>
                    <option value="other">Người thân khác</option>
                  </select>
                </label>
              </div>
              <div className="field-row">
                <label className="field">
                  <span>Ngày sinh người thân</span>
                  <input
                    type="date"
                    required
                    value={relDob}
                    onChange={(e) => {
                      setRelDob(e.target.value);
                    }}
                  />
                </label>
                <label className="field">
                  <span>Giới tính người thân</span>
                  <select
                    value={relGender}
                    onChange={(e) => {
                      setRelGender(e.target.value as Gender);
                    }}
                  >
                    <option value="female">Nữ</option>
                    <option value="male">Nam</option>
                    <option value="other">Khác</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Số điện thoại liên hệ</span>
                <input
                  type="tel"
                  required
                  placeholder="0912345678"
                  value={relPhone}
                  onChange={(e) => {
                    setRelPhone(e.target.value);
                  }}
                />
              </label>
              <div className="field-row">
                <label className="field">
                  <span>Tiền sử dị ứng (nếu có)</span>
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="Ví dụ: Dị ứng Penicillin"
                    value={relAllergies}
                    onChange={(e) => {
                      setRelAllergies(e.target.value);
                    }}
                  />
                </label>
                <label className="field">
                  <span>Bệnh nền (nếu có)</span>
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="Ví dụ: Tăng huyết áp"
                    value={relConditions}
                    onChange={(e) => {
                      setRelConditions(e.target.value);
                    }}
                  />
                </label>
              </div>
              <button
                type="submit"
                className="button button--primary button--sm"
                disabled={addFamilyMutation.isPending}
              >
                {addFamilyMutation.isPending ? "Đang lưu…" : "Thêm người thân"}
              </button>
              {familyNotice ? <StatusBanner message={familyNotice} /> : null}
              {familyError ? <ErrorBanner message={familyError} /> : null}
            </form>
          </section>

          <section className="panel" aria-labelledby="waitlist-heading">
            <div className="panel__header">
              <div className="panel__title">
                <span className="panel__icon" aria-hidden="true">
                  <CalendarIcon />
                </span>
                <div>
                  <h2 id="waitlist-heading">Danh sách chờ lịch trống</h2>
                  <p className="panel__subtitle">
                    Hệ thống sẽ báo qua chuông thông báo ngay khi bác sĩ có người huỷ lịch
                  </p>
                </div>
              </div>
            </div>

            {waitlistItems.length === 0 ? (
              <p className="empty__hint">
                Bạn chưa đăng ký chờ lịch trống nào. Khi gặp ngày bác sĩ đã kín lịch, hãy bấm "Báo
                tôi khi có lịch trống".
              </p>
            ) : (
              <ul className="family-list" aria-label="Danh sách chờ lịch trống">
                {waitlistItems.map((item) => (
                  <li key={item.id} className="family-card">
                    <div>
                      <p className="family-card__name">
                        <a href={doctorDetailHref(item.doctor_id)}>
                          {doctorLabel({ title: item.doctor_title, full_name: item.doctor_name })}
                        </a>
                        <span
                          className={`trust-pill ${
                            item.status === "notified"
                              ? "trust-pill--insurance"
                              : "trust-pill--room"
                          }`}
                        >
                          {item.status === "notified" ? "Đã có lịch mở!" : "Đang theo dõi"}
                        </span>
                      </p>
                      <p className="family-card__meta">
                        {item.specialty_name} · Ngày{" "}
                        {formatDate(`${item.desired_date}T00:00:00+07:00`)} ·{" "}
                        {WAITLIST_PERIOD_LABELS[item.period]}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="button button--ghost button--sm"
                      disabled={cancelWaitlistMutation.isPending}
                      onClick={() => {
                        cancelWaitlistMutation.mutate(item.id);
                      }}
                    >
                      Huỷ theo dõi
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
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
      title="Hồ sơ cá nhân & Gia đình"
      subtitle="Cập nhật thông tin liên hệ, quản lý hồ sơ người thân, danh sách chờ và mật khẩu."
    >
      {content}
    </SiteFrame>
  );
}
