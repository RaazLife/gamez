import { isAccountGender } from "@/lib/account-profile-types";
import type { AccountGender, AccountProfileDetails } from "@/lib/account-profile-types";
export type { AccountGender, AccountProfileDetails } from "@/lib/account-profile-types";

export const MAX_ACCOUNT_FULL_NAME_LENGTH = 100;
export const MAX_ACCOUNT_COUNTRY_LENGTH = 100;
export const MAX_ACCOUNT_PHONE_LENGTH = 32;

export type AccountProfileValidation =
  | { ok: true; profile: AccountProfileDetails }
  | { ok: false; error: string };

function cleanOptionalText(value: unknown, maximumLength: number) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, maximumLength);
}

export function validateAccountProfile(input: unknown): AccountProfileValidation {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Complete your account profile before saving." };
  }

  const values = input as Record<string, unknown>;
  const fullName = cleanOptionalText(values.fullName, MAX_ACCOUNT_FULL_NAME_LENGTH);
  if (fullName.length < 2 || fullName.length > MAX_ACCOUNT_FULL_NAME_LENGTH) {
    return { ok: false, error: "Enter your full name between 2 and 100 characters." };
  }

  const country = cleanOptionalText(values.country, MAX_ACCOUNT_COUNTRY_LENGTH);
  if (typeof values.country === "string" && values.country.trim().length > MAX_ACCOUNT_COUNTRY_LENGTH) {
    return { ok: false, error: "Country must be 100 characters or shorter." };
  }
  if (country && country.length < 2) {
    return { ok: false, error: "Enter a country name with at least 2 characters." };
  }

  const phone = typeof values.phone === "string" ? values.phone.trim() : "";
  if (phone.length > MAX_ACCOUNT_PHONE_LENGTH) {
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

  return {
    ok: true,
    profile: {
      fullName,
      country: country || null,
      phone: phone || null,
      gender,
    },
  };
}
