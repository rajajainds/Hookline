import { useState, type CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { useAuthMe } from "../api/auth";
import { ApiError } from "../api/client";
import { useCreateSet, useSessionSummary } from "../api/sets";
import { AppShell } from "../components/AppShell";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { MarqueeText } from "../components/MarqueeText";
import { useSessionStore } from "../store/useSession";
import { useWizardStore } from "../store/useWizard";

export function EndScreen() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const config = useSessionStore((s) => s.config);
  const setId = useSessionStore((s) => s.setId);
  const clearSession = useSessionStore((s) => s.clearSession);
  const resetWizard = useWizardStore((s) => s.reset);

  const authMe = useAuthMe();
  const user = authMe.data?.user ?? null;

  const summaryQuery = useSessionSummary(sessionId ?? null);
  const createSet = useCreateSet();

  const [saveStage, setSaveStage] = useState<"prompt" | "naming" | "saved" | "dismissed">("prompt");
  const [setName, setSetName] = useState("");
  const [saveError, setSaveError] = useState("");

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!setName.trim() || !summaryQuery.data) return;
    setSaveError("");
    try {
      await createSet.mutateAsync({
        name: setName.trim(),
        config: config ? { ...config } : {},
        song_ids: summaryQuery.data.items.map((item) => item.song_id),
      });
      setSaveStage("saved");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSaveError("Sign in with Google to save this set.");
      } else {
        setSaveError("Could not save this set.");
      }
    }
  };

  const handleNewSet = () => {
    clearSession();
    resetWizard();
    navigate("/");
  };

  const summary = summaryQuery.data;

  const isSavedSet = Boolean(setId);

  return (
    <AppShell narrow>
      <div className="hl-page-head">
        <div>
          <p className="hl-eyebrow">Set complete</p>
          <h1 className="hl-title">That was the set</h1>
          {summary && (
            <div className="hl-counter-hero">
              <span className="hl-counter-pill">{`${summary.played_count} played`}</span>
              <span className="hl-counter-pill hl-counter-pill--muted">
                {`${summary.skipped_count} skipped`}
              </span>
            </div>
          )}
        </div>
        <div className="hl-inline-row">
          <button type="button" className="hl-primary-btn hl-btn--hero" onClick={handleNewSet}>
            New set
          </button>
        </div>
      </div>

      {summaryQuery.isError && (
        <div className="hl-alert" role="alert">
          <span>Could not load session summary.</span>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => void summaryQuery.refetch()}
          >
            Retry
          </button>
        </div>
      )}

      {!isSavedSet && saveStage === "prompt" && (
        <section className="hl-panel-card hl-panel-card--raised" aria-label="Save set prompt">
          <p className="hl-request-title">Save this set?</p>
          <div className="hl-inline-row">
            <button type="button" className="hl-primary-btn" onClick={() => setSaveStage("naming")}>
              Yes
            </button>
            <button
              type="button"
              className="hl-ghost-btn"
              onClick={() => setSaveStage("dismissed")}
            >
              No
            </button>
          </div>
        </section>
      )}

      {!isSavedSet && saveStage === "naming" && !user && (
        <section
          className="hl-panel-card hl-panel-card--raised"
          aria-label="Sign in with Google to save set"
        >
          <p className="hl-request-title">Sign in with Google to save this set</p>
          <p className="hl-muted-text" style={{ marginBottom: "var(--s3)" }}>
            Your saved sets are tied to your Google account so you can reopen them anytime.
          </p>
          <GoogleSignInButton />
          <div className="hl-inline-row" style={{ marginTop: "var(--s3)" }}>
            <button
              type="button"
              className="hl-ghost-btn"
              onClick={() => setSaveStage("dismissed")}
            >
              Don&apos;t save
            </button>
          </div>
        </section>
      )}

      {!isSavedSet && saveStage === "naming" && user && (
        <section className="hl-panel-card hl-panel-card--raised" aria-label="Name your set">
          <p className="hl-muted-text" style={{ marginBottom: "var(--s3)" }}>
            Saving as {user.name} ({user.email})
          </p>
          <form className="hl-inline-row" onSubmit={handleSave}>
            <label htmlFor="end-set-name" className="hl-sr-only">
              Set name
            </label>
            <input
              id="end-set-name"
              type="text"
              aria-label="Set name"
              placeholder="Give this set a name..."
              value={setName}
              onChange={(e) => setSetName(e.target.value)}
              required
            />
            <button type="submit" className="hl-primary-btn" disabled={createSet.isPending}>
              {createSet.isPending ? "Saving..." : "Save"}
            </button>
            <button
              type="button"
              className="hl-ghost-btn"
              onClick={() => setSaveStage("dismissed")}
            >
              Don&apos;t save
            </button>
          </form>
          {saveError && <p className="hl-error-text">{saveError}</p>}
        </section>
      )}

      {saveStage === "saved" && (
        <div className="hl-alert" role="status">
          <span>Saved to my sets</span>
          <Link to="/sets" className="hl-secondary-btn">
            View My sets
          </Link>
        </div>
      )}

      {summary && (
        <ol className="hl-set-list">
          {summary.items.map((item, idx) => {
            const isSkipped = item.status === "skipped";
            return (
              <li
                key={`${item.song_id}-${idx}`}
                className={
                  isSkipped
                    ? "hl-song-row hl-end-row hl-end-row--skipped"
                    : "hl-song-row hl-end-row"
                }
                style={{ "--i": idx } as CSSProperties}
              >
                <span className="hl-queue-pos hl-mono">{idx + 1}.</span>
                <div className="hl-song-main">
                  <div className="hl-song-title-line">
                    <h2 className="hl-song-title">
                      <MarqueeText text={item.title} />
                    </h2>
                    <span className={isSkipped ? "hl-badge hl-badge--sun" : "hl-badge"}>
                      {item.status}
                    </span>
                  </div>
                  {item.artists.length > 0 && (
                    <p className="hl-song-meta">
                      <MarqueeText text={item.artists.join(", ")} />
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </AppShell>
  );
}
