import { safeHttpsUrl } from "@/lib/game-source";

export const MIN_DEVELOPER_BIO_LENGTH = 50;
export const MAX_DEVELOPER_BIO_LENGTH = 1_000;
export const MAX_DEVELOPER_NAME_LENGTH = 100;
export const MAX_DEVELOPER_URL_LENGTH = 2_048;

export type DeveloperProfileInput = {
  displayName: string;
  socialUrl: string;
  websiteUrl: string;
  bio: string;
};

export type NormalizedDeveloperProfile = {
  contactEmail: string;
  displayName: string;
  socialUrl: string;
  websiteUrl: string | null;
  bio: string;
};

export type DeveloperProfileValidation =
  | { ok: true; profile: NormalizedDeveloperProfile }
  | { ok: false; error: string };

export function isValidAccountEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validateDeveloperProfile(
  input: unknown,
  verifiedEmail: string,
): DeveloperProfileValidation {
  if (!isValidAccountEmail(verifiedEmail)) {
    return { ok: false, error: "Use a valid, confirmed email address on your PlayThox account." };
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Complete your developer profile before applying." };
  }

  const values = input as Record<string, unknown>;
  const displayName = typeof values.displayName === "string"
    ? values.displayName.trim().replace(/\s+/g, " ")
    : "";
  if (displayName.length < 2 || displayName.length > MAX_DEVELOPER_NAME_LENGTH) {
    return { ok: false, error: "Enter a developer or studio name between 2 and 100 characters." };
  }

  const socialInput = typeof values.socialUrl === "string" ? values.socialUrl.trim() : "";
  const socialUrl = socialInput.length <= MAX_DEVELOPER_URL_LENGTH ? safeHttpsUrl(socialInput) : null;
  if (!socialUrl) {
    return { ok: false, error: "Add a valid public HTTPS social or portfolio profile URL." };
  }

  const websiteInput = typeof values.websiteUrl === "string" ? values.websiteUrl.trim() : "";
  if (websiteInput.length > MAX_DEVELOPER_URL_LENGTH) {
    return { ok: false, error: "Your website URL must be 2,048 characters or shorter." };
  }
  const websiteUrl = websiteInput ? safeHttpsUrl(websiteInput) : null;
  if (websiteInput && !websiteUrl) {
    return { ok: false, error: "Your website must be a valid public HTTPS URL." };
  }

  const bio = typeof values.bio === "string"
    ? values.bio.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim()
    : "";
  if (bio.length < MIN_DEVELOPER_BIO_LENGTH || bio.length > MAX_DEVELOPER_BIO_LENGTH) {
    return {
      ok: false,
      error: `Write a developer bio between ${MIN_DEVELOPER_BIO_LENGTH} and ${MAX_DEVELOPER_BIO_LENGTH} characters.`,
    };
  }

  return {
    ok: true,
    profile: {
      contactEmail: verifiedEmail.trim().toLowerCase(),
      displayName,
      socialUrl,
      websiteUrl,
      bio,
    },
  };
}

export function isCompleteDeveloperProfile(
  value: unknown,
  verifiedEmail: string,
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const validation = validateDeveloperProfile({
    displayName: row.display_name,
    socialUrl: row.social_url,
    websiteUrl: row.website_url ?? "",
    bio: row.bio,
  }, verifiedEmail);
  return validation.ok &&
    typeof row.contact_email === "string" &&
    row.contact_email.trim().toLowerCase() === validation.profile.contactEmail;
}
