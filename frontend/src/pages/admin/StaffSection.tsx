import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createStaffAccount, fetchStaff, setStaffActive } from "../../api/clinic";
import { describeError, type ErrorDescription } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ROLE_LABELS } from "../../labels";
import type { Account } from "../../types";

export function StaffSection({ currentAccount }: { currentAccount: Account }): ReactNode {
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"receptionist" | "admin">("receptionist");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ErrorDescription | null>(null);

  const staffQuery = useQuery({ queryKey: ["admin-staff"], queryFn: fetchStaff });

  const createMutation = useMutation({
    mutationFn: createStaffAccount,
    onSuccess: (created) => {
      setError(null);
      setNotice(`Đã tạo tài khoản ${ROLE_LABELS[created.role]}: ${created.email}.`);
      setFullName("");
      setEmail("");
      setPassword("");
      void queryClient.invalidateQueries({ queryKey: ["admin-staff"] });
    },
    onError: (err: unknown) => {
      setNotice(null);
      setError(describeError(err));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      setStaffActive(userId, isActive),
    onSuccess: (updated) => {
      setError(null);
      setNotice(
        updated.is_active
          ? `Đã mở khoá tài khoản ${updated.email}.`
          : `Đã khoá và đăng xuất tài khoản ${updated.email}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["admin-staff"] });
    },
    onError: (err: unknown) => {
      setNotice(null);
      setError(describeError(err));
    },
  });

  return (
    <div className="admin-stack">
      <section className="panel" aria-labelledby="new-staff-heading">
        <h2 id="new-staff-heading">Thêm tài khoản Lễ tân / Quản trị</h2>
        <p className="panel__subtitle">
          Tài khoản bác sĩ được tạo cùng hồ sơ bác sĩ ở mục Bác sĩ.
        </p>

        <form
          className="booking-form"
          onSubmit={(event) => {
            event.preventDefault();
            setNotice(null);
            setError(null);
            createMutation.mutate({
              full_name: fullName.trim(),
              email: email.trim(),
              password,
              role,
            });
          }}
        >
          <div className="field-row">
            <label className="field">
              <span>Họ và tên</span>
              <input
                type="text"
                required
                maxLength={100}
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Email đăng nhập</span>
              <input
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                }}
              />
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span>Mật khẩu (tối thiểu 8 ký tự)</span>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Vai trò</span>
              <select
                value={role}
                onChange={(e) => {
                  setRole(e.target.value as "receptionist" | "admin");
                }}
              >
                <option value="receptionist">Lễ tân</option>
                <option value="admin">Quản trị viên</option>
              </select>
            </label>
          </div>
          <button
            type="submit"
            className="button button--primary"
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? "Đang tạo…" : "Tạo tài khoản nhân sự"}
          </button>
        </form>

        {notice ? <StatusBanner message={notice} /> : null}
        {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}
      </section>

      <section className="panel" aria-labelledby="staff-list-heading">
        <h2 id="staff-list-heading">Danh sách tài khoản nhân sự</h2>
        {staffQuery.isPending ? (
          <p className="loading" role="status">
            Đang tải danh sách nhân sự…
          </p>
        ) : staffQuery.error ? (
          <ErrorBanner message={describeError(staffQuery.error).message} />
        ) : !staffQuery.data || staffQuery.data.length === 0 ? (
          <p className="empty__hint">Chưa có tài khoản nhân sự nào.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Họ tên / Email</th>
                <th scope="col">Vai trò</th>
                <th scope="col">Trạng thái</th>
                <th scope="col">
                  <span className="sr-only">Thao tác</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {staffQuery.data.map((member) => {
                const isSelf = member.id === currentAccount.id;
                return (
                  <tr key={member.id}>
                    <td>
                      <span className="cell-strong">{member.full_name}</span>
                      <span className="cell-meta">{member.email}</span>
                    </td>
                    <td>{ROLE_LABELS[member.role]}</td>
                    <td>
                      <span
                        className={`badge ${member.is_active ? "badge--checked_in" : "badge--cancelled"}`}
                      >
                        {member.is_active ? "Đang hoạt động" : "Đã khoá"}
                      </span>
                    </td>
                    <td className="table__actions">
                      {!isSelf ? (
                        <button
                          type="button"
                          className={`button button--sm ${
                            member.is_active ? "button--danger-ghost" : "button--ghost"
                          }`}
                          disabled={toggleMutation.isPending}
                          onClick={() => {
                            toggleMutation.mutate({
                              userId: member.id,
                              isActive: !member.is_active,
                            });
                          }}
                        >
                          {member.is_active ? "Khoá tài khoản" : "Mở khoá"}
                        </button>
                      ) : (
                        <span className="cell-meta">Tài khoản hiện tại</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
