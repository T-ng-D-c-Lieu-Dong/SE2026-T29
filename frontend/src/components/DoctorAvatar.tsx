import type { ReactNode } from "react";

const TONES = ["teal", "blue", "indigo", "emerald", "amber", "rose"] as const;

function pickTone(seed: string): (typeof TONES)[number] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return TONES[hash % TONES.length] ?? "teal";
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "BS";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

interface DoctorAvatarProps {
  fullName: string;
  avatarUrl?: string | null;
  specialtyName?: string;
  size?: "sm" | "md" | "lg";
}

export function DoctorAvatar({
  fullName,
  avatarUrl,
  specialtyName,
  size = "md",
}: DoctorAvatarProps): ReactNode {
  const tone = pickTone(specialtyName || fullName);
  if (avatarUrl) {
    return (
      <span className={`doc-avatar doc-avatar--${size}`} aria-hidden="true">
        <img src={avatarUrl} alt="" />
      </span>
    );
  }
  return (
    <span
      className={`doc-avatar doc-avatar--${size} doc-avatar--${tone}`}
      aria-hidden="true"
    >
      {getInitials(fullName)}
    </span>
  );
}
