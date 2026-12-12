export type PlayerStreakDay = {
  date: string;
  played: boolean;
};

export type PlayerStreakSummary = {
  currentStreak: number;
  bestStreak: number;
  activeDays: number;
  lastActiveDate: string | null;
  todayPlayed: boolean;
  utcToday: string;
  recentDays: PlayerStreakDay[];
};

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function parsePlayerStreakSummary(value: unknown): PlayerStreakSummary | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const summary = value as Record<string, unknown>;
  if (
    !isCount(summary.currentStreak)
    || !isCount(summary.bestStreak)
    || !isCount(summary.activeDays)
    || summary.currentStreak > summary.bestStreak
    || summary.bestStreak > summary.activeDays
    || (summary.lastActiveDate !== null && !isIsoDate(summary.lastActiveDate))
    || typeof summary.todayPlayed !== "boolean"
    || !isIsoDate(summary.utcToday)
    || !Array.isArray(summary.recentDays)
    || summary.recentDays.length > 35
  ) return null;

  const recentDays: PlayerStreakDay[] = [];
  let previousDate = "";
  for (const value of summary.recentDays) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const day = value as Record<string, unknown>;
    if (!isIsoDate(day.date) || typeof day.played !== "boolean" || day.date <= previousDate) return null;
    previousDate = day.date;
    recentDays.push({ date: day.date, played: day.played });
  }

  if (summary.todayPlayed !== recentDays.some((day) => day.date === summary.utcToday && day.played)) return null;
  if (summary.lastActiveDate && summary.lastActiveDate > summary.utcToday) return null;

  return {
    currentStreak: summary.currentStreak,
    bestStreak: summary.bestStreak,
    activeDays: summary.activeDays,
    lastActiveDate: summary.lastActiveDate,
    todayPlayed: summary.todayPlayed,
    utcToday: summary.utcToday,
    recentDays,
  };
}
