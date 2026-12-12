import { isAccountGender } from "@/lib/account-profile-types";
import type { AccountGender, PlayerProfileDetails } from "@/lib/account-profile-types";

export const PLAYER_AVATAR_IDS = ["spark", "fox", "owl", "bot", "cat", "trophy", "rocket", "gamepad"] as const;
export const PLAYER_COVER_IDS = ["aurora", "sunset", "summit", "arcade", "forest", "moonlit"] as const;

export type PlayerAvatarId = (typeof PLAYER_AVATAR_IDS)[number];
export type PlayerCoverId = (typeof PLAYER_COVER_IDS)[number];

export const DEFAULT_PLAYER_AVATAR_ID: PlayerAvatarId = "spark";
export const DEFAULT_PLAYER_COVER_ID: PlayerCoverId = "aurora";

export const DEFAULT_PLAYER_PROFILE: PlayerProfileDetails = {
  fullName: null,
  country: null,
  phone: null,
  gender: null,
  username: "",
  avatarId: DEFAULT_PLAYER_AVATAR_ID,
  coverId: DEFAULT_PLAYER_COVER_ID,
  showOnLeaderboard: false,
};

export function isPlayerAvatarId(value: unknown): value is PlayerAvatarId {
  return typeof value === "string" && PLAYER_AVATAR_IDS.includes(value as PlayerAvatarId);
}

export function isPlayerCoverId(value: unknown): value is PlayerCoverId {
  return typeof value === "string" && PLAYER_COVER_IDS.includes(value as PlayerCoverId);
}

export function normalizePlayerUsername(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/^@+/, "").toLowerCase();
}

export function createDefaultPlayerUsername(userId: string) {
  const suffix = userId.toLowerCase().replace(/[^a-f0-9]/g, "").slice(0, 12);
  return `player_${suffix || "arcade"}`;
}

export function shapePlayerProfile(row: Record<string, unknown> | null, userId: string): PlayerProfileDetails {
  const fullName = typeof row?.full_name === "string" ? row.full_name : null;
  const country = typeof row?.country === "string" ? row.country : null;
  const phone = typeof row?.phone === "string" ? row.phone : null;
  const gender = isAccountGender(row?.gender) ? row.gender : null;
  const username = normalizePlayerUsername(row?.username) || createDefaultPlayerUsername(userId);
  return {
    fullName,
    country,
    phone,
    gender,
    username,
    avatarId: isPlayerAvatarId(row?.avatar_id) ? row.avatar_id : DEFAULT_PLAYER_AVATAR_ID,
    coverId: isPlayerCoverId(row?.cover_id) ? row.cover_id : DEFAULT_PLAYER_COVER_ID,
    showOnLeaderboard: row?.leaderboard_opt_in === true,
  };
}

export type PlayerProfileValidation =
  | { ok: true; profile: PlayerProfileDetails }
  | { ok: false; error: string };

function cleanOptionalText(value: unknown, maximumLength: number) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, maximumLength);
}

export function validatePlayerProfile(input: unknown): PlayerProfileValidation {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Complete your player profile before saving." };
  }

  const values = input as Record<string, unknown>;
  const username = normalizePlayerUsername(values.username);
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return { ok: false, error: "Choose a username with 3–20 letters, numbers, or underscores." };
  }

  const fullName = cleanOptionalText(values.fullName, 100);
  if (typeof values.fullName === "string" && values.fullName.trim().length > 100) {
    return { ok: false, error: "Full name must be 100 characters or shorter." };
  }
  if (fullName && fullName.length < 2) {
    return { ok: false, error: "Enter a full name with at least 2 characters, or leave it blank." };
  }

  const country = cleanOptionalText(values.country, 100);
  if (typeof values.country === "string" && values.country.trim().length > 100) {
    return { ok: false, error: "Country must be 100 characters or shorter." };
  }
  if (country && country.length < 2) {
    return { ok: false, error: "Enter a country name with at least 2 characters." };
  }

  const phone = typeof values.phone === "string" ? values.phone.trim() : "";
  if (phone.length > 32) {
    return { ok: false, error: "Phone number must be 32 characters or shorter." };
  }
  if (phone && (!/^\+?[0-9().\-\s]+$/.test(phone) || (phone.match(/[0-9]/g)?.length ?? 0) < 7 || (phone.match(/[0-9]/g)?.length ?? 0) > 15)) {
    return { ok: false, error: "Enter a phone number with 7–15 digits." };
  }

  const genderValue = values.gender;
  if (genderValue !== undefined && genderValue !== null && genderValue !== "" && !isAccountGender(genderValue)) {
    return { ok: false, error: "Choose one of the available gender options or leave it blank." };
  }
  const gender: AccountGender | null = isAccountGender(genderValue) ? genderValue : null;

  if (!isPlayerAvatarId(values.avatarId)) {
    return { ok: false, error: "Choose one of the available player avatars." };
  }
  if (!isPlayerCoverId(values.coverId)) {
    return { ok: false, error: "Choose one of the available profile covers." };
  }
  if (values.showOnLeaderboard !== undefined && typeof values.showOnLeaderboard !== "boolean") {
    return { ok: false, error: "Choose whether to appear on the public leaderboard." };
  }
  return {
    ok: true,
    profile: {
      fullName: fullName || null,
      country: country || null,
      phone: phone || null,
      gender,
      username,
      avatarId: values.avatarId,
      coverId: values.coverId,
      showOnLeaderboard: values.showOnLeaderboard === true,
    },
  };
}
