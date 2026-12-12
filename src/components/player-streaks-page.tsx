"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CalendarDays, Flame, LoaderCircle, RefreshCw, ShieldCheck, Trophy, UserRound } from "lucide-react";
import { PlayerDashboardFrame } from "@/components/player-dashboard-frame";
import { usePlayerAuth } from "@/components/player-auth";
import { parsePlayerStreakSummary } from "@/lib/player-streaks";
import type { PlayerStreakSummary } from "@/lib/player-streaks";

function formatCount(value: number) {
  return new Intl.NumberFormat("en-IN").format(value);
}

function formatLongDate(value: string | null) {
  if (!value) return "No play days yet";
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return "No play days yet";
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(date);
}

function dayLabel(value: string) {
  return new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" }).format(new Date(`${value}T00:00:00.000Z`));
}

function Calendar({ summary }: { summary: PlayerStreakSummary }) {
  const firstDayOffset = summary.recentDays.length
    ? (new Date(`${summary.recentDays[0].date}T00:00:00.000Z`).getUTCDay() + 6) % 7
    : 0;
  const weekdayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  return (
    <div className="player-streak-calendar" role="group" aria-label="Recent 28-day play calendar">
      <div className="player-streak-weekday-labels" aria-hidden="true">
        {weekdayLabels.map((label) => <span key={label}>{label}</span>)}
      </div>
      <div className="player-streak-calendar-grid">
        {Array.from({ length: firstDayOffset }, (_, index) => <span className="player-streak-calendar-blank" key={`blank-${index}`} aria-hidden="true" />)}
        {summary.recentDays.map((day) => (
          <span
            className={`player-streak-calendar-day${day.played ? " is-played" : ""}${day.date === summary.utcToday ? " is-today" : ""}`}
            key={day.date}
            aria-label={`${formatLongDate(day.date)}: ${day.played ? "game played" : "no game recorded"}${day.date === summary.utcToday ? ", today UTC" : ""}`}
            title={`${dayLabel(day.date)} · ${day.date} UTC`}
          >
            <span>{Number(day.date.slice(-2))}</span>
            {day.played && <i aria-hidden="true" />}
          </span>
        ))}
      </div>
      <div className="player-streak-calendar-legend"><span><i className="is-played" /> Game played</span><span><i /> No play recorded</span></div>
    </div>
  );
}

export function PlayerStreaksPage() {
  const { client, user, authReady, openAuthDialog } = usePlayerAuth();
  const [summary, setSummary] = useState<PlayerStreakSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadStreak = useCallback(async () => {
    if (!user?.id || !user.email_confirmed_at) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/player/streaks", { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as { error?: string; streak?: unknown };
      if (!response.ok) throw new Error(body.error || "Could not load your play streak.");
      const nextSummary = parsePlayerStreakSummary(body.streak);
      if (!nextSummary) throw new Error("Your play streak could not be verified. Please refresh to try again.");
      setSummary(nextSummary);
    } catch (error) {
      setSummary(null);
      setError(error instanceof Error ? error.message : "Could not load your play streak.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authReady || !user?.email_confirmed_at) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadStreak();
    });
    return () => { active = false; };
  }, [authReady, loadStreak, user]);

  const content = !authReady ? (
    <section className="player-self-account-state" role="status"><LoaderCircle className="account-spinner" size={18} aria-hidden="true" /> Checking your player account…</section>
  ) : !client ? (
    <section className="player-self-account-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Player accounts are not configured.</strong><p>Play streaks are temporarily unavailable.</p></div></section>
  ) : !user ? (
    <section className="player-self-account-state player-self-account-signin">
      <span className="account-panel-icon"><UserRound size={19} aria-hidden="true" /></span>
      <div><span className="article-index">PLAYER STREAKS</span><h2>Sign in to track your play days.</h2><p>Start any game while signed in and your daily streak will follow your player account across devices. Guest plays stay private to that browser and do not count here.</p><button className="button button-primary" type="button" onClick={() => openAuthDialog("signin")}>Sign in or create a player account <ArrowRight size={15} aria-hidden="true" /></button></div>
    </section>
  ) : !user.email_confirmed_at ? (
    <section className="player-self-account-state"><ShieldCheck size={20} aria-hidden="true" /><div><strong>Confirm your player account email.</strong><p>Confirm your account and sign in again to start saving streak days.</p></div></section>
  ) : loading && !summary ? (
    <section className="player-self-account-state" role="status"><LoaderCircle className="account-spinner" size={18} aria-hidden="true" /> Loading your play streak…</section>
  ) : error ? (
    <section className="player-self-account-state player-streak-error" role="alert"><div><strong>Could not load your streak.</strong><p>{error}</p><button className="button button-quiet" type="button" onClick={() => void loadStreak()}><RefreshCw size={14} aria-hidden="true" /> Try again</button></div></section>
  ) : !summary ? (
    <section className="player-self-account-state"><div><strong>Your streak is ready.</strong><p>Launch a game while signed in to record your first play day.</p></div></section>
  ) : (
    <div className="player-streak-content" aria-busy={loading}>
      <section className="player-streak-hero" aria-labelledby="player-streak-hero-title">
        <div className="player-streak-hero-copy">
          <span className="player-streak-hero-kicker"><Flame size={15} aria-hidden="true" /> YOUR CURRENT RUN</span>
          <h2 id="player-streak-hero-title">{summary.currentStreak ? `${formatCount(summary.currentStreak)} ${summary.currentStreak === 1 ? "day" : "days"}` : "A fresh start."}</h2>
          <p>{summary.todayPlayed ? "Today is in the books. Come back tomorrow to keep it going." : summary.currentStreak ? "Your run is alive. Play once today to keep the chain going." : "Launch a game today to start your first streak."}</p>
          <Link className="player-streak-play-link" href="/#explore">Find a game <ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
        <div className="player-streak-flame-art" aria-hidden="true"><Flame size={45} strokeWidth={1.6} /><strong>{formatCount(summary.currentStreak)}</strong><span>DAY RUN</span></div>
      </section>

      <section className="player-streak-stats" aria-label="Play streak statistics">
        <article><span><Flame size={15} aria-hidden="true" /> CURRENT STREAK</span><strong>{formatCount(summary.currentStreak)}</strong><small>{summary.currentStreak === 1 ? "consecutive day" : "consecutive days"}</small></article>
        <article><span><Trophy size={15} aria-hidden="true" /> BEST STREAK</span><strong>{formatCount(summary.bestStreak)}</strong><small>longest run so far</small></article>
        <article><span><CalendarDays size={15} aria-hidden="true" /> ACTIVE DAYS</span><strong>{formatCount(summary.activeDays)}</strong><small>days with a signed-in launch</small></article>
      </section>

      <section className="player-streak-history" aria-labelledby="player-streak-calendar-title">
        <div className="player-streak-history-heading">
          <div className="player-section-heading-icon"><CalendarDays size={17} aria-hidden="true" /></div>
          <div><span className="article-index">YOUR LAST 28 DAYS</span><h3 id="player-streak-calendar-title">Show up, one day at a time.</h3></div>
          <span className={`player-streak-today-status${summary.todayPlayed ? " is-played" : ""}`}><i />{summary.todayPlayed ? "Played today" : "Not yet today"}</span>
        </div>
        <Calendar summary={summary} />
        <div className="player-streak-last-play"><span>LAST ACTIVE DAY</span><strong>{formatLongDate(summary.lastActiveDate)}</strong></div>
      </section>

      <div className="player-streak-note"><ShieldCheck size={16} aria-hidden="true" /><p>Streaks use UTC calendar days so the same run works across devices. A day counts when a confirmed player account launches a game; guest launches do not count. Your streaks are private to you.</p></div>
      {loading && <p className="player-streak-refresh-status" role="status"><LoaderCircle className="account-spinner" size={13} aria-hidden="true" /> Updating your streak…</p>}
    </div>
  );

  return (
    <PlayerDashboardFrame
      active="streaks"
      eyebrow="YOUR PLAY RHYTHM"
      title="Keep the good run going."
      description="Small play breaks add up. See your current run, personal best, and the days you showed up."
    >
      {content}
    </PlayerDashboardFrame>
  );
}
