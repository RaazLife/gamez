"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, LoaderCircle, LockKeyhole, RefreshCw, Trophy } from "lucide-react";
import { PlayerDashboardFrame } from "@/components/player-dashboard-frame";
import { isPlayerAvatarId, type PlayerAvatarId } from "@/lib/player-profile";

type LeaderboardEntry = {
  rank: number;
  username: string;
  avatarId: PlayerAvatarId;
  activeDays: number;
};

const avatarSymbols: Record<PlayerAvatarId, string> = {
  spark: "⚡",
  fox: "🦊",
  owl: "🦉",
  bot: "🤖",
  cat: "🐱",
  trophy: "🏆",
  rocket: "🚀",
  gamepad: "🎮",
};

function parseEntries(value: unknown): LeaderboardEntry[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const entries = (value as Record<string, unknown>).entries;
  if (!Array.isArray(entries) || entries.length > 100) return [];
  return entries.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const entry = value as Record<string, unknown>;
    if (
      typeof entry.rank !== "number" || !Number.isSafeInteger(entry.rank) || entry.rank < 1
      || typeof entry.username !== "string" || !/^[a-z0-9_]{3,20}$/.test(entry.username)
      || !isPlayerAvatarId(entry.avatarId)
      || typeof entry.activeDays !== "number" || !Number.isSafeInteger(entry.activeDays) || entry.activeDays < 1
    ) return [];
    return [{ rank: entry.rank, username: entry.username, avatarId: entry.avatarId, activeDays: entry.activeDays }];
  });
}

function formatCount(value: number) {
  return new Intl.NumberFormat("en-IN").format(value);
}

export function PlayerLeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/player/leaderboard", { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Could not load the player leaderboard.");
      setEntries(parseEntries(body));
    } catch (error) {
      setEntries([]);
      setError(error instanceof Error ? error.message : "Could not load the player leaderboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadLeaderboard();
    });
    return () => { active = false; };
  }, [loadLeaderboard]);

  return (
    <PlayerDashboardFrame
      active="leaderboard"
      eyebrow="THE PLAYER BOARD"
      title="A little friendly rivalry."
      description="See who has made the most active play days. Every entry is opt-in, and ties share a place."
    >
      <section className="player-leaderboard-panel" aria-labelledby="player-leaderboard-title">
        <div className="player-leaderboard-panel-heading">
          <div className="player-section-heading-icon"><Trophy size={18} aria-hidden="true" /></div>
          <div><span className="article-index">TRACKED ACTIVE DAYS · OPT-IN PLAYERS</span><h2 id="player-leaderboard-title">Most active players</h2></div>
          <button className="player-dashboard-refresh" type="button" onClick={() => void loadLeaderboard()} disabled={loading} aria-label="Refresh leaderboard">
            {loading ? <LoaderCircle className="account-spinner" size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
          </button>
        </div>

        <div className="player-leaderboard-explainer">
          <span className="player-leaderboard-privacy-mark"><LockKeyhole size={16} aria-hidden="true" /></span>
          <p><strong>Only active days count.</strong> One day is earned when a signed-in player launches a game. Your email, full name, location, and phone never appear here.</p>
          <Link href="/account#player-profile-editor">Manage visibility <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>

        {loading ? (
          <div className="player-dashboard-empty" role="status"><LoaderCircle className="account-spinner" size={18} aria-hidden="true" /> Loading the leaderboard…</div>
        ) : error ? (
          <div className="player-dashboard-empty player-dashboard-empty-error" role="alert"><span>{error}</span><button className="button button-quiet" type="button" onClick={() => void loadLeaderboard()}>Try again <RefreshCw size={14} aria-hidden="true" /></button></div>
        ) : entries.length === 0 ? (
          <div className="player-dashboard-empty player-leaderboard-empty">
            <span className="player-leaderboard-empty-icon"><Trophy size={22} aria-hidden="true" /></span>
            <h3>The board is yours to start.</h3>
            <p>No tracked active days are on the board yet. Create a profile, switch on public leaderboard visibility, save your profile, then launch a game to earn your first active day.</p>
            <Link className="button button-primary" href="/account#player-profile-editor">Set up your player profile <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        ) : (
          <ol className="player-leaderboard-list" aria-label="Public player leaderboard">
            {entries.map((entry) => (
              <li className={`player-leaderboard-row${entry.rank <= 3 ? ` player-leaderboard-rank-${entry.rank}` : ""}`} key={entry.username}>
                <span className="player-leaderboard-rank" aria-label={`Rank ${entry.rank}`}>{entry.rank < 10 ? `0${entry.rank}` : entry.rank}</span>
                <span className={`player-leaderboard-avatar player-avatar-${entry.avatarId}`} aria-hidden="true">{avatarSymbols[entry.avatarId]}</span>
                <span className="player-leaderboard-player"><strong>@{entry.username}</strong><small>{entry.rank === 1 ? "Top player" : `Rank ${entry.rank}`}</small></span>
                <span className="player-leaderboard-days"><strong>{formatCount(entry.activeDays)}</strong><small>{entry.activeDays === 1 ? "active day" : "active days"}</small></span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <p className="player-leaderboard-footnote">PlayThox records signed-in game launches to count active days. Daily tracking starts with this feature; older aggregate activity is not reconstructed. This is a community activity board, not a verified competitive score or prize ranking.</p>
    </PlayerDashboardFrame>
  );
}
