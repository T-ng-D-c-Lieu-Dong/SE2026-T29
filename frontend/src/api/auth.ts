import type {
  Account,
  ChangePasswordInput,
  LoginInput,
  ProfileUpdateInput,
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

export function updateMe(input: ProfileUpdateInput): Promise<Account> {
  return apiFetch<Account>("/api/auth/me", { method: "PATCH", body: JSON.stringify(input) });
}

export function changePassword(input: ChangePasswordInput): Promise<void> {
  return apiFetch<void>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
