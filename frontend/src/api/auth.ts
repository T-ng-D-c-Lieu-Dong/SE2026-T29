import type {
  Account,
  LoginInput,
  PasswordChangeInput,
  ProfileInput,
  RegisterInput,
} from "../types";
import { apiFetch, UnauthorizedError } from "./client";

/** The signed-in account, or null when nobody is signed in. */
export async function fetchMe(): Promise<Account | null> {
  try {
    return await apiFetch<Account>("/api/auth/me");
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return null;
    }
    throw error;
  }
}

export function login(input: LoginInput): Promise<Account> {
  return apiFetch<Account>("/api/auth/login", { method: "POST", body: JSON.stringify(input) });
}

export function register(input: RegisterInput): Promise<Account> {
  return apiFetch<Account>("/api/auth/register", { method: "POST", body: JSON.stringify(input) });
}

export function logout(): Promise<void> {
  return apiFetch<void>("/api/auth/logout", { method: "POST" });
}

/** Change the signed-in patient's own details; answers with the account as it now is. */
export function updateProfile(input: ProfileInput): Promise<Account> {
  return apiFetch<Account>("/api/me/profile", { method: "PATCH", body: JSON.stringify(input) });
}

/** Change the account's password. The account's other sessions end; this one stays. */
export function changePassword(input: PasswordChangeInput): Promise<void> {
  return apiFetch<void>("/api/me/password", { method: "POST", body: JSON.stringify(input) });
}
