export const ACCOUNT_GENDER_OPTIONS = [
  { value: "woman", label: "Woman" },
  { value: "man", label: "Man" },
  { value: "non_binary", label: "Non-binary" },
  { value: "another_identity", label: "Another identity" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
] as const;

export type AccountGender = (typeof ACCOUNT_GENDER_OPTIONS)[number]["value"];

export function isAccountGender(value: unknown): value is AccountGender {
  return typeof value === "string" && ACCOUNT_GENDER_OPTIONS.some((option) => option.value === value);
}

export type AccountProfileDetails = {
  fullName: string | null;
  country: string | null;
  phone: string | null;
  gender: AccountGender | null;
};

export type PlayerProfileDetails = AccountProfileDetails & {
  username: string;
  avatarId: string;
  coverId: string;
  showOnLeaderboard: boolean;
};

export type AccountAuthActivityEvent = {
  occurredAt: string;
  ipAddress: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  browserName: string | null;
  browserVersion: string | null;
  operatingSystem: string | null;
  deviceType: string | null;
  userAgent: string | null;
};

export type AccountAuthActivitySummary = {
  signup: AccountAuthActivityEvent | null;
  lastLogin: AccountAuthActivityEvent | null;
};
