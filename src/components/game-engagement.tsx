"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, MessageSquareText, Share2, Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { usePlayerAuth } from "@/components/player-auth";

type Reaction = "like" | "dislike" | null;
type Engagement = { rating: number | null; reaction: Reaction; feedback: string | null };
type FeedbackItem = { text: string; updatedAt: string };
type Summary = {
  ratingCount: number;
  averageRating: number;
  likes: number;
  dislikes: number;
  feedbackCount: number;
  feedback: FeedbackItem[];
};
type ApiBody = {
  error?: string;
  summary?: Summary | null;
  myEngagement?: Engagement | null;
  ok?: boolean;
};

const blankEngagement: Engagement = { rating: null, reaction: null, feedback: null };
const blankSummary: Summary = { ratingCount: 0, averageRating: 0, likes: 0, dislikes: 0, feedbackCount: 0, feedback: [] };

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
}

export function GameEngagement({ slug, title }: { slug: string; title: string }) {
  const { user, authReady, openAuthDialog } = usePlayerAuth();
  const [summary, setSummary] = useState<Summary>(blankSummary);
  const [draft, setDraft] = useState<Engagement>(blankEngagement);
  const [hasSavedEngagement, setHasSavedEngagement] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [shareMessage, setShareMessage] = useState("");

  const loadEngagement = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(slug)}/engagement`, { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as ApiBody;
      if (!response.ok) throw new Error(body.error || "Player feedback could not be loaded.");
      setSummary(body.summary ?? blankSummary);
      setDraft(body.myEngagement ?? blankEngagement);
      setHasSavedEngagement(Boolean(body.myEngagement));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Player feedback could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadEngagement();
    });
    return () => { active = false; };
  }, [loadEngagement, user?.id]);

  async function saveEngagement() {
    if (!authReady || saving) return;
    if (!user) {
      setStatusMessage("Sign in with a confirmed PlayThox account to save a rating or feedback. Playing stays free.");
      openAuthDialog("signin");
      return;
    }
    if (!user.email_confirmed_at) {
      setStatusMessage("Confirm your PlayThox account email before posting player feedback.");
      return;
    }
    if (draft.feedback && draft.feedback.trim().length < 3) {
      setErrorMessage("Write at least three characters, or clear the note before saving.");
      return;
    }

    setSaving(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(slug)}/engagement`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          rating: draft.rating,
          reaction: draft.reaction,
          feedback: draft.feedback?.trim() || null,
        }),
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as ApiBody;
      if (!response.ok) throw new Error(body.error || "Your feedback could not be saved.");
      setStatusMessage("Thanks — your rating and feedback are saved. Your written note is visible to other players and the developer.");
      setHasSavedEngagement(Boolean(draft.rating || draft.reaction || draft.feedback?.trim()));
      await loadEngagement();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Your feedback could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function shareGame() {
    setShareMessage("");
    const url = `${window.location.origin}/games/${encodeURIComponent(slug)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Play ${title} on PlayThox`, text: `Try ${title}, a free browser game on PlayThox.`, url });
        setShareMessage("Game shared.");
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareMessage("Game link copied.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setShareMessage("Game link copied.");
      } catch {
        window.prompt("Copy the game link:", url);
      }
    }
  }

  function chooseReaction(reaction: Exclude<Reaction, null>) {
    setDraft((current) => ({ ...current, reaction: current.reaction === reaction ? null : reaction }));
    setStatusMessage("");
  }

  return (
    <section className="game-engagement" aria-labelledby="game-engagement-title">
      <div className="game-engagement-heading">
        <div><span className="article-index">PLAYER FEEDBACK</span><h2 id="game-engagement-title">How was {title}?</h2><p>Rate it, react, or leave a short note for the developer.</p></div>
        <button className="game-share-button" type="button" onClick={() => void shareGame()}><Share2 size={14} aria-hidden="true" /> Share game</button>
      </div>

      <div className="game-engagement-summary" aria-label="Game ratings and reactions">
        <span className="game-average-rating"><Star size={16} fill="currentColor" aria-hidden="true" /><strong>{summary.ratingCount ? summary.averageRating.toFixed(1) : "—"}</strong><small>{summary.ratingCount} {summary.ratingCount === 1 ? "rating" : "ratings"}</small></span>
        <span><ThumbsUp size={14} aria-hidden="true" /> {summary.likes} likes</span>
        <span><ThumbsDown size={14} aria-hidden="true" /> {summary.dislikes} dislikes</span>
        <span><MessageSquareText size={14} aria-hidden="true" /> {summary.feedbackCount} notes</span>
      </div>

      <div className="game-engagement-editor">
        <div className="game-rating-input">
          <span>Your star rating</span>
          <div role="group" aria-label="Choose a rating from one to five stars">
            {[1, 2, 3, 4, 5].map((value) => (
              <button type="button" key={value} aria-label={`${value} ${value === 1 ? "star" : "stars"}`} aria-pressed={draft.rating === value} onClick={() => { setDraft((current) => ({ ...current, rating: current.rating === value ? null : value })); setStatusMessage(""); }}>
                <Star size={19} fill={draft.rating !== null && value <= draft.rating ? "currentColor" : "none"} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        <div className="game-reaction-input" role="group" aria-label="Like or dislike this game">
          <button className={draft.reaction === "like" ? "game-reaction-active" : ""} type="button" aria-pressed={draft.reaction === "like"} onClick={() => chooseReaction("like")}><ThumbsUp size={14} aria-hidden="true" /> Like</button>
          <button className={draft.reaction === "dislike" ? "game-reaction-active" : ""} type="button" aria-pressed={draft.reaction === "dislike"} onClick={() => chooseReaction("dislike")}><ThumbsDown size={14} aria-hidden="true" /> Dislike</button>
        </div>
      </div>

      <label className="game-feedback-field">
        <span>Written feedback <small>Optional · shown publicly without your account name</small></span>
        <textarea value={draft.feedback ?? ""} onChange={(event) => { const feedback = event.currentTarget.value; setDraft((current) => ({ ...current, feedback: feedback || null })); setStatusMessage(""); }} rows={3} maxLength={1000} placeholder="What did you enjoy, or what could be better?" />
        <small>{(draft.feedback ?? "").length}/1,000</small>
      </label>

      {errorMessage && <p className="game-engagement-error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="game-engagement-status" role="status">{statusMessage}</p>}
      {shareMessage && <p className="game-engagement-status" role="status">{shareMessage}</p>}
      <div className="game-engagement-actions">
        <span>{user ? "One account can leave one editable response per game." : "A confirmed PlayThox account is needed to save feedback."}</span>
        <button className="button button-primary" type="button" onClick={() => void saveEngagement()} disabled={!authReady || saving || loading}>
          {saving ? <LoaderCircle className="game-engagement-spinner" size={14} aria-hidden="true" /> : <MessageSquareText size={14} aria-hidden="true" />}
          {saving ? "Saving…" : hasSavedEngagement ? "Update feedback" : "Save feedback"}
        </button>
        {hasSavedEngagement && <button className="game-engagement-reset" type="button" onClick={() => { setDraft(blankEngagement); setStatusMessage("Your saved rating and note will be removed when you save."); }} disabled={saving}>Clear my response</button>}
      </div>

      {summary.feedback.length > 0 && (
        <div className="game-public-feedback">
          <h3>Recent player notes</h3>
          <ul>{summary.feedback.map((item, index) => <li key={`${item.updatedAt}-${index}`}><p>{item.text}</p><time>{item.updatedAt ? formatDate(item.updatedAt) : "Recently"}</time></li>)}</ul>
        </div>
      )}
      {loading && <p className="game-engagement-loading" role="status">Loading player feedback…</p>}
    </section>
  );
}
