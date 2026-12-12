export type AccountProfileDetails = {
  fullName: string | null;
  country: string | null;
  phone: string | null;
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
