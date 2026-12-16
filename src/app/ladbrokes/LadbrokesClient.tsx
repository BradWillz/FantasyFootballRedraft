"use client";

import { useState, useEffect } from "react";
import PostseasonClient from "./PostseasonClient";

type Owner = {
  rosterId: number;
  ownerId: string;
  displayName: string;
  username: string;
};

type Matchup = { id: number; team1: Owner; team2: Owner };
type Tiebreakers = { highestScorerRosterId: number; lowestScorerRosterId: number };
type Submission = { rosterId: number; picks: Record<string, number>; tiebreakers?: Tiebreakers; mutes?: number[]; lockedAt: string };
type RevealedPicks = { rosterId: number; displayName: string; picks: Record<string, number>; tiebreakers?: Tiebreakers; mutes?: number[] };
type LockStatus = { rosterId: number; displayName: string; locked: boolean };
type WeeklyResult = { week: number; settled: boolean; winners: Array<{ rosterId: number; displayName: string; correct: number; tiebreakCorrect: number }>; standings: Array<{ rosterId: number; displayName: string; correct: number; incorrect: number; total: number; tiebreakCorrect: number }> };
type LadbrokesState = { season: string; seasons: string[]; open: boolean; ended: boolean; finalWeek: number; seasonSettled: boolean; week: number; lastCompletedWeek: number; lockDeadline: string | null; picksLocked: boolean; matchups: Matchup[]; owners: Owner[]; user: Owner | null; ownSubmission: Submission | null; revealedPicks: RevealedPicks[] | null; lockStatus: LockStatus[]; history: WeeklyResult[]; isAdmin: boolean };
type AccessOwner = Owner & { hasCode: boolean };

const MUTES_REQUIRED = 3;
const MUTES_FROM_WEEK = 6;

function MuteAvatar({ username }: { username: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/avatars/${username.replace("@", "")}.jpg`} alt="" className="h-16 w-16 rounded-full border-2 border-white/20 object-cover sm:h-20 sm:w-20" onError={(event) => { event.currentTarget.src = "/avatars/default.jpg"; }} />
  );
}

export default function LadbrokesClient() {
  const [activeTab, setActiveTab] = useState<"picks" | "status" | "results" | "access">("picks");
  const [experience, setExperience] = useState<"regular" | "postseason" | null>(null);
  const [state, setState] = useState<LadbrokesState | null>(null);
  const [accessOwners, setAccessOwners] = useState<AccessOwner[]>([]);
  const [newCodes, setNewCodes] = useState<Record<number, string>>({});
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [highestScorerRosterId, setHighestScorerRosterId] = useState<number | null>(null);
  const [lowestScorerRosterId, setLowestScorerRosterId] = useState<number | null>(null);
  const [mutes, setMutes] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [resettingRosterId, setResettingRosterId] = useState<number | null>(null);
  const [resetError, setResetError] = useState("");
  const [resetStatus, setResetStatus] = useState("");

  const loadState = async (season?: string) => {
    const response = await fetch(`/api/ladbrokes${season ? `?season=${encodeURIComponent(season)}` : ""}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Unable to refresh Ladbrokes picks. Please reload the page.");
    const next = await response.json() as LadbrokesState;
    setState(next);
    setLoadError("");
    setPicks(next.ownSubmission?.picks ?? {});
    setHighestScorerRosterId(next.ownSubmission?.tiebreakers?.highestScorerRosterId ?? null);
    setLowestScorerRosterId(next.ownSubmission?.tiebreakers?.lowestScorerRosterId ?? null);
    setMutes(next.ownSubmission?.mutes ?? []);
    if (next.isAdmin && next.open) {
      const accessResponse = await fetch("/api/ladbrokes/access", { cache: "no-store" });
      if (accessResponse.ok) setAccessOwners((await accessResponse.json()).owners);
    }
  };

  useEffect(() => {
    void loadState().catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Unable to load Ladbrokes."));
  }, []);

  const signIn = async () => {
    setError("");
    const response = await fetch("/api/ladbrokes/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    if (!response.ok) return setError("That access code was not accepted.");
    setCode("");
    await loadState();
  };

  const signOut = async () => {
    await fetch("/api/ladbrokes/session", { method: "DELETE" });
    setPicks({});
    setHighestScorerRosterId(null);
    setLowestScorerRosterId(null);
    setMutes([]);
    await loadState();
  };

  const lockPicks = async () => {
    if (!state) return;
    setSaving(true);
    setError("");
    const tiebreakers = highestScorerRosterId != null && lowestScorerRosterId != null
      ? { highestScorerRosterId, lowestScorerRosterId }
      : undefined;
    const response = await fetch("/api/ladbrokes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ season: state.season, week: state.week, picks, tiebreakers, mutes: state.week >= MUTES_FROM_WEEK ? mutes : undefined }) });
    setSaving(false);
    if (!response.ok) return setError((await response.json()).error || "Unable to lock picks.");
    await loadState();
  };

  const generateCode = async (rosterId: number) => {
    const response = await fetch("/api/ladbrokes/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rosterId }) });
    if (!response.ok) return;
    const result = await response.json();
    setNewCodes((current) => ({ ...current, [rosterId]: result.code }));
    await loadState();
  };

  const revokeCode = async (rosterId: number) => {
    if (!confirm("Revoke this owner's Ladbrokes access code?")) return;
    await fetch("/api/ladbrokes/access", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rosterId }) });
    setNewCodes((current) => { const next = { ...current }; delete next[rosterId]; return next; });
    await loadState();
  };

  const resetPicks = async (owner: LockStatus) => {
    if (!state || resettingRosterId !== null) return;
    if (!confirm(`Reset ${owner.displayName}'s Week ${state.week} picks, tiebreakers and mute votes? Only their entry will be cleared. They must pick again before first kickoff.`)) return;
    setResettingRosterId(owner.rosterId);
    setResetError("");
    setResetStatus("");
    try {
      const response = await fetch("/api/ladbrokes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ season: state.season, week: state.week, rosterId: owner.rosterId }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        setResetError(result.error ?? "Unable to reset picks.");
        return;
      }
      setResetStatus(`${owner.displayName}'s Week ${state.week} entry was reset. They can sign in with their existing code and pick again before first kickoff.`);
      await loadState();
    } catch (error) {
      setResetError(error instanceof Error ? error.message : "Unable to reset or refresh picks. Please reload and check their lock status.");
    } finally {
      setResettingRosterId(null);
    }
  };

  if (!state) return <div className="p-8 text-center text-white/60" role={loadError ? "alert" : "status"}>{loadError || "Loading the Week's book..."}</div>;
  if ((experience ?? (state.ended ? "postseason" : "regular")) === "postseason") return <PostseasonClient onRegularSeason={() => setExperience("regular")} />;
  const usesTiebreakers = state.week >= 3;
  const tiebreakersComplete = !usesTiebreakers || (
    highestScorerRosterId != null
    && lowestScorerRosterId != null
    && highestScorerRosterId !== lowestScorerRosterId
  );
  const usesMutes = state.week >= MUTES_FROM_WEEK;
  const mutesComplete = !usesMutes || mutes.length === MUTES_REQUIRED;
  const mutesLocked = !!state.ownSubmission || state.picksLocked;
  const toggleMute = (rosterId: number) => setMutes((current) => current.includes(rosterId) ? current.filter((id) => id !== rosterId) : current.length < MUTES_REQUIRED ? [...current, rosterId] : current);
  const allPicked = state.matchups.length > 0 && Object.keys(picks).length === state.matchups.length && tiebreakersComplete && mutesComplete;
  const lockDeadline = state.lockDeadline ? new Date(state.lockDeadline).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "";
  const seasonStandings = Array.from(state.history.filter((week) => week.settled).reduce((totals, week) => {
    for (const entry of week.standings) {
      const current = totals.get(entry.rosterId) ?? { rosterId: entry.rosterId, displayName: entry.displayName, correct: 0, incorrect: 0, weeklyWins: 0 };
      current.correct += entry.correct;
      current.incorrect += entry.incorrect;
      if (week.winners.some((winner) => winner.rosterId === entry.rosterId)) current.weeklyWins += 1;
      totals.set(entry.rosterId, current);
    }
    return totals;
  }, new Map<number, { rosterId: number; displayName: string; correct: number; incorrect: number; weeklyWins: number }>()).values()).sort((left, right) => right.weeklyWins - left.weeklyWins || right.correct - left.correct || left.displayName.localeCompare(right.displayName));
  const champions = state.seasonSettled && seasonStandings.length
    ? seasonStandings.filter((entry) => entry.weeklyWins === seasonStandings[0].weeklyWins && entry.correct === seasonStandings[0].correct) : [];
  const performances = state.history.filter((week) => week.settled).flatMap((week) => week.standings.map((entry) => ({ ...entry, week: week.week })));
  const best = performances.length ? Math.max(...performances.map((entry) => entry.correct)) : null;
  const worst = performances.length ? Math.min(...performances.map((entry) => entry.correct)) : null;
  const tab = state.open ? activeTab : "results";

  return (
    <div>
      <div className="tool-feature__header p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-3 text-3xl font-bold text-white sm:text-4xl"><span className="text-4xl">🎰</span> Ladbrokes</h1>
          {state.ended && <span className="border border-emerald-200/30 px-3 py-1 text-xs font-bold tracking-widest text-emerald-100">SEASON COMPLETE</span>}
        </div>
        {state.open ? <p className="mt-2 text-emerald-100">Place your bets on this week&apos;s matchups</p> : <div className="mt-5 max-w-3xl"><p className="text-2xl font-black tracking-wide text-white sm:text-3xl">THE HOUSE IS CLOSED</p><p className="mt-2 text-emerald-100">{state.ended ? "The regular season is complete. Fourteen weeks of questionable decisions, misplaced confidence and absolutely no financial regulation. The books are closed until next season." : "The books will open when the regular season begins."}</p></div>}
      </div>
      <div className="league-tabs league-tabs__list">
        <button onClick={() => setExperience("postseason")} className="league-tab league-tab--idle">Postseason Special</button>
        {state.open && <button onClick={() => setActiveTab("picks")} className={`league-tab ${tab === "picks" ? "league-tab--active" : "league-tab--idle"}`}>Week {state.week} Picks</button>}
        {state.open && <button onClick={() => setActiveTab("status")} className={`league-tab ${tab === "status" ? "league-tab--active" : "league-tab--idle"}`}>Lock Status</button>}
        <button onClick={() => setActiveTab("results")} className={`league-tab ${tab === "results" ? "league-tab--active" : "league-tab--idle"}`}>Results & History</button>
        {state.open && state.isAdmin && <button onClick={() => setActiveTab("access")} className={`league-tab ${tab === "access" ? "league-tab--active" : "league-tab--idle"}`}>Access Codes</button>}
      </div>

      <div className="p-6 sm:p-8">
        {loadError && <p role="alert" className="mb-4 text-red-400">{loadError}</p>}
        {tab === "picks" && !state.user && (
          <div className="mx-auto max-w-md py-8">
            <p className="eyebrow">Private entry</p>
            <h2 className="text-3xl font-bold uppercase text-white">Enter your access code</h2>
            <p className="mt-2 text-white/60">Your code identifies your roster. Everyone&apos;s selections stay hidden until you lock your own.</p>
            <input type="password" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} onKeyDown={(event) => event.key === "Enter" && void signIn()} placeholder="PERSONAL ACCESS CODE" className="mt-6 w-full border border-white/20 bg-black/30 p-3 font-mono uppercase text-white outline-none focus:border-lime-300" autoFocus />
            {error && <p className="mt-3 text-red-400">{error}</p>}
            <button type="button" onClick={signIn} disabled={!code.trim()} className="tool-command mt-4 w-full p-3 disabled:opacity-40">Open my picks</button>
          </div>
        )}

        {tab === "picks" && state.user && (
          <div>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
              <div><p className="eyebrow">Signed in as</p><h2 className="text-3xl font-bold uppercase text-white">{state.user.displayName}</h2><p className="text-white/50">Week {state.week} · {state.ownSubmission ? "Picks locked" : state.picksLocked ? "Selections closed" : `${Object.keys(picks).length}/${state.matchups.length} selected`}</p><p className={state.picksLocked ? "mt-1 text-sm font-bold text-orange-300" : "mt-1 text-sm text-white/50"}>{state.picksLocked ? "Locked at first kickoff" : "Locks at first kickoff"}: {lockDeadline}</p></div>
              <button type="button" onClick={signOut} className="tool-command px-4 py-2">Sign out</button>
            </div>
            {state.matchups.length === 0 ? <p className="py-12 text-center text-white/60">Sleeper has not published Week {state.week} matchups yet.</p> : (
              <div className="grid gap-4 lg:grid-cols-2">
                {state.matchups.map((matchup) => (
                  <section key={matchup.id} className="tool-panel p-4">
                    <p className="mb-3 text-xs font-bold uppercase text-white/50">Sleeper matchup {matchup.id}</p>
                    {[matchup.team1, matchup.team2].map((team) => {
                      const selected = picks[String(matchup.id)] === team.rosterId;
                      const selectors = state.revealedPicks?.filter((entry) => entry.picks[String(matchup.id)] === team.rosterId) ?? [];
                      return <button key={team.rosterId} type="button" disabled={!!state.ownSubmission || state.picksLocked} onClick={() => setPicks((current) => ({ ...current, [String(matchup.id)]: team.rosterId }))} className={`mb-2 w-full border p-4 text-left transition-colors disabled:cursor-default ${selected ? "border-lime-300 bg-lime-300/10" : "border-white/10 bg-black/20 hover:border-white/30"}`}><strong className="block text-lg text-white">{team.displayName}</strong><span className="text-sm text-white/50">{team.username}</span>{state.ownSubmission && <span className="mt-3 flex flex-wrap gap-2">{selectors.length > 0 ? selectors.map((entry) => <span key={entry.rosterId} className="border border-white/15 bg-black/30 px-2 py-1 text-xs font-bold uppercase text-white/75">{entry.displayName}</span>) : <span className="text-xs text-white/35">No locked picks</span>}</span>}</button>;
                    })}
                  </section>
                ))}
              </div>
            )}
            {usesTiebreakers && state.matchups.length > 0 && (
              <section className="tool-panel mt-6 p-5" aria-labelledby="ladbrokes-tiebreaker-title">
                <p className="eyebrow">Weekly tiebreaker</p>
                <h3 id="ladbrokes-tiebreaker-title" className="text-2xl font-bold uppercase text-white">Pick the scoring extremes</h3>
                <p className="mt-1 text-sm text-white/60">These decide the winner when game-pick totals are tied.</p>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-2 text-sm font-bold text-white">
                    Highest scorer of the week
                    <select
                      value={highestScorerRosterId ?? ""}
                      onChange={(event) => setHighestScorerRosterId(Number(event.target.value))}
                      disabled={!!state.ownSubmission || state.picksLocked}
                      className="wheel-admin-field disabled:cursor-default disabled:opacity-70"
                    >
                      <option value="" disabled>Select a manager</option>
                      {state.owners.map((owner) => <option key={owner.rosterId} value={owner.rosterId}>{owner.displayName}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-2 text-sm font-bold text-white">
                    Lowest scorer of the week
                    <select
                      value={lowestScorerRosterId ?? ""}
                      onChange={(event) => setLowestScorerRosterId(Number(event.target.value))}
                      disabled={!!state.ownSubmission || state.picksLocked}
                      className="wheel-admin-field disabled:cursor-default disabled:opacity-70"
                    >
                      <option value="" disabled>Select a manager</option>
                      {state.owners.map((owner) => <option key={owner.rosterId} value={owner.rosterId}>{owner.displayName}</option>)}
                    </select>
                  </label>
                </div>
                {highestScorerRosterId != null && highestScorerRosterId === lowestScorerRosterId && (
                  <p className="mt-3 text-sm text-orange-300">Choose a different manager for each tiebreaker.</p>
                )}
                {state.ownSubmission && state.revealedPicks && (
                  <div className="mt-5 border-t border-white/10 pt-4">
                    <p className="mb-3 text-xs font-bold uppercase text-white/50">Locked selections</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {state.revealedPicks.map((entry) => {
                        const highest = state.owners.find((owner) => owner.rosterId === entry.tiebreakers?.highestScorerRosterId)?.displayName;
                        const lowest = state.owners.find((owner) => owner.rosterId === entry.tiebreakers?.lowestScorerRosterId)?.displayName;
                        return <div key={entry.rosterId} className="border border-white/10 bg-black/20 p-3 text-sm"><strong className="block text-white">{entry.displayName}</strong><span className="block text-white/60">Highest: {highest ?? "Not selected"}</span><span className="block text-white/60">Lowest: {lowest ?? "Not selected"}</span></div>;
                      })}
                    </div>
                  </div>
                )}
              </section>
            )}
            {usesMutes && state.matchups.length > 0 && (
              <section className="tool-panel mt-6 p-5" aria-labelledby="ladbrokes-mutes-title">
                <p className="eyebrow">Weekly vote</p>
                <h3 id="ladbrokes-mutes-title" className="text-2xl font-bold uppercase text-white">Top 3 mutes of Week {state.week - 1}</h3>
                <p className="mt-1 text-sm text-white/60">Tap the three biggest mutes. The vote is counted in the newsletter and the season ranking. You can&apos;t vote for yourself.</p>
                <p className="mt-3 text-sm font-bold text-lime-300">{mutes.length}/{MUTES_REQUIRED} chosen</p>
                <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                  {state.owners.filter((owner) => owner.rosterId !== state.user?.rosterId).map((owner) => {
                    const rank = mutes.indexOf(owner.rosterId);
                    const selected = rank >= 0;
                    return (
                      <button key={owner.rosterId} type="button" aria-pressed={selected} disabled={mutesLocked || (!selected && mutes.length >= MUTES_REQUIRED)} onClick={() => toggleMute(owner.rosterId)} className={`relative flex flex-col items-center gap-2 border p-3 text-center transition-colors disabled:cursor-default ${selected ? "border-lime-300 bg-lime-300/15" : "border-white/10 bg-black/20 hover:border-white/30 disabled:opacity-40"}`}>
                        {selected && <span className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-lime-300 text-xs font-black text-black">{rank + 1}</span>}
                        <MuteAvatar username={owner.username} />
                        <strong className="text-sm text-white">{owner.displayName}</strong>
                      </button>
                    );
                  })}
                </div>
                {state.ownSubmission && state.revealedPicks && (
                  <div className="mt-5 border-t border-white/10 pt-4">
                    <p className="mb-3 text-xs font-bold uppercase text-white/50">Locked mute votes</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {state.revealedPicks.map((entry) => <div key={entry.rosterId} className="border border-white/10 bg-black/20 p-3 text-sm"><strong className="block text-white">{entry.displayName}</strong><span className="block text-white/60">{entry.mutes?.length ? entry.mutes.map((id) => state.owners.find((owner) => owner.rosterId === id)?.displayName ?? `Team ${id}`).join(", ") : "Not selected"}</span></div>)}
                    </div>
                  </div>
                )}
              </section>
            )}
            {error && <p className="mt-4 text-center text-red-400">{error}</p>}
            {state.ownSubmission ? <div className="mt-6 border border-lime-300/40 bg-lime-300/10 p-5 text-center"><strong className="text-lime-300">Picks locked for Week {state.week}</strong><p className="mt-1 text-sm text-white/60">Your entry is final. Other locked selections are now shown above.</p></div> : state.picksLocked ? <div className="mt-6 border border-orange-300/40 bg-orange-300/10 p-5 text-center"><strong className="text-orange-300">Week {state.week} selections are closed</strong><p className="mt-1 text-sm text-white/60">The first game has kicked off. No late entries can be submitted.</p></div> : <button type="button" onClick={lockPicks} disabled={!allPicked || saving} className="tool-command mt-6 w-full p-4 disabled:opacity-40">{saving ? "Locking..." : allPicked ? "Lock in all picks" : Object.keys(picks).length < state.matchups.length ? `Choose ${state.matchups.length - Object.keys(picks).length} more game picks` : usesMutes && tiebreakersComplete ? `Choose ${MUTES_REQUIRED - mutes.length} more mutes` : "Choose both tiebreakers"}</button>}
          </div>
        )}

        {tab === "status" && (
          <div>
            <div className="mb-6">
              <p className="eyebrow">Week {state.week}</p>
              <h2 className="text-3xl font-bold uppercase text-white">Who&apos;s locked in?</h2>
              <p className="mt-2 text-white/60">Completion is public. Selections unlock only after you submit your own.</p>
              {state.isAdmin && <p className="mt-2 text-sm text-white/60">{state.picksLocked ? "First kickoff has passed. Picks can no longer be reset." : "Commissioner: reset one owner's current-week entry to let them pick again before first kickoff. Everyone else's picks and all access codes stay unchanged."}</p>}
            </div>
            {state.isAdmin && resetError && <p role="alert" className="mb-4 text-red-400">{resetError}</p>}
            {state.isAdmin && resetStatus && <p role="status" className="mb-4 text-lime-300">{resetStatus}</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {state.lockStatus.map((owner) => (
                <div key={owner.rosterId} className="tool-panel flex flex-wrap items-center justify-between gap-3 p-4">
                  <strong className="text-white">{owner.displayName}</strong>
                  <span className={owner.locked ? "text-lime-300" : "text-white/40"}>{owner.locked ? "Locked in" : "Not submitted"}</span>
                  {state.isAdmin && owner.locked && (
                    <button type="button" onClick={() => void resetPicks(owner)} disabled={state.picksLocked || resettingRosterId !== null} aria-label={`Reset ${owner.displayName}'s picks`} className="tool-command tool-command--danger px-3 py-2 disabled:cursor-not-allowed disabled:opacity-40">
                      {resettingRosterId === owner.rosterId ? "Resetting..." : "Reset picks"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "results" && (
          <div>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">{state.season} · Through Week {state.lastCompletedWeek}</p><h2 className="text-3xl font-bold uppercase text-white">Results & History</h2><p className="mt-2 text-white/60">Weekly wins decide the table, followed by correct picks. Results update when Sleeper finalizes each week.</p></div>{state.seasons.length > 1 && <label className="grid gap-1 text-xs font-bold uppercase text-white/60">Season<select className="wheel-admin-field" value={state.season} onChange={(event) => { setActiveTab("results"); void loadState(event.target.value).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Unable to load season.")); }}>{state.seasons.map((season) => <option key={season} value={season}>{season}</option>)}</select></label>}</div>
            {state.ended && !state.seasonSettled && <p className="mb-6 border-l-2 border-amber-300 pl-4 text-sm text-amber-100">Final standings are pending until all regular-season results are settled by Sleeper.</p>}
            {!state.open && champions.length > 0 && <div className="mb-6 border border-amber-300/40 bg-gradient-to-r from-amber-300/15 to-transparent p-5"><p className="text-xs font-bold uppercase tracking-widest text-amber-200">🏆 {champions.length === 1 ? "Ladbrokes champion" : "Ladbrokes champions"}</p><p className="mt-2 text-2xl font-black uppercase text-white sm:text-3xl">{champions.map((entry) => entry.displayName).join(" & ")}</p><p className="mt-1 text-sm text-amber-100/80">{champions[0].weeklyWins} weekly wins · {champions[0].correct} correct picks</p></div>}
            {state.history.length === 0 ? <div className="tool-panel p-8 text-center"><strong className="text-xl text-white">No completed weeks yet</strong><p className="mt-2 text-white/60">Week 1 results will appear here after Sleeper marks the matchups final.</p></div> : <>
              <section className="mb-6"><h3 className="mb-3 text-xl font-bold uppercase text-white">{state.seasonSettled ? "Final leaderboard" : "Season table"}</h3><div className="overflow-x-auto"><table className="w-full min-w-[560px] border-collapse text-left"><thead><tr className="border-b border-white/15 text-xs uppercase text-white/50"><th className="p-3">Owner</th><th className="p-3 text-center">Weekly wins</th><th className="p-3 text-center">Correct</th><th className="p-3 text-center">Incorrect</th><th className="p-3 text-center">Accuracy</th></tr></thead><tbody>{seasonStandings.map((entry) => { const rank = seasonStandings.findIndex((other) => other.weeklyWins === entry.weeklyWins && other.correct === entry.correct) + 1; return <tr key={entry.rosterId} className={`border-b border-white/10 ${state.seasonSettled && rank === 1 ? "bg-amber-300/10" : state.seasonSettled && rank === 2 ? "bg-slate-300/5" : state.seasonSettled && rank === 3 ? "bg-orange-400/5" : ""}`}><td className="p-3 font-bold text-white"><span className={rank === 1 ? "text-amber-300" : rank === 2 ? "text-slate-300" : rank === 3 ? "text-orange-300" : "text-white/40"}>{state.seasonSettled && rank === 1 ? "🏆" : rank}.</span> {entry.displayName}</td><td className="p-3 text-center text-lime-300">{entry.weeklyWins}</td><td className="p-3 text-center text-white/70">{entry.correct}</td><td className="p-3 text-center text-white/70">{entry.incorrect}</td><td className="p-3 text-center text-white/70">{entry.correct + entry.incorrect ? `${(entry.correct / (entry.correct + entry.incorrect) * 100).toFixed(1)}%` : "—"}</td></tr>; })}</tbody></table></div><p className="mt-2 text-xs text-white/45">Accuracy excludes tied or unresolved matchups. Weekly tiebreakers determine each week&apos;s winner.</p></section>
              {performances.length > 0 && <div className="mb-8 grid gap-3 border-y border-white/10 py-4 sm:grid-cols-2">{([["Best week", best], ["Worst week", worst]] as const).map(([label, score]) => <div key={label}><p className="text-xs font-bold uppercase tracking-wider text-white/50">{label} · {score} correct</p><p className="mt-1 text-sm text-white/80">{performances.filter((entry) => entry.correct === score).map((entry) => `${entry.displayName} (Week ${entry.week})`).join(", ")}</p></div>)}</div>}
              <h3 className="mb-3 text-xl font-bold uppercase text-white">Weekly breakdown</h3><div className="divide-y divide-white/10 border-y border-white/10">{state.history.map((week) => <details key={week.week} className="group py-4"><summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2"><span className="font-bold text-white">Week {week.week} <span className="ml-2 font-normal text-white/60">{!week.settled ? "Awaiting final scores" : week.winners.length === 0 ? "No entries" : week.winners.length === 1 ? `${week.winners[0].displayName} wins` : `${week.winners.map((winner) => winner.displayName).join(" & ")} tie`}</span></span><span className="text-sm text-lime-300">{week.settled && week.winners[0] ? `${week.winners[0].correct}/${week.standings[0]?.total ?? 0} correct` : ""} <span aria-hidden="true">⌄</span></span></summary>{week.settled && week.standings.length > 0 && <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{week.standings.map((entry, index) => <div key={entry.rosterId} className="flex justify-between border border-white/10 bg-black/20 px-3 py-2"><span className="text-white/80">{index + 1}. {entry.displayName}</span><strong className="text-white">{entry.correct}/{entry.total}{week.week >= 3 ? ` + ${entry.tiebreakCorrect}/2 TB` : ""}</strong></div>)}</div>}</details>)}</div>
            </>}
          </div>
        )}

        {tab === "access" && state.isAdmin && (
          <div><div className="mb-6"><p className="eyebrow">Commissioner only</p><h2 className="text-3xl font-bold uppercase text-white">Owner access</h2><p className="mt-2 text-white/60">Codes are shown once when generated. Send each code privately.</p></div><div className="space-y-3">{accessOwners.map((owner) => <div key={owner.rosterId} className="tool-panel flex flex-wrap items-center justify-between gap-3 p-4"><div><strong className="block text-white">{owner.displayName}</strong><span className="text-sm text-white/50">{owner.hasCode ? "Code active" : "No code"}</span></div>{newCodes[owner.rosterId] && <code className="border border-lime-300/30 bg-black/30 px-3 py-2 text-lime-300">{newCodes[owner.rosterId]}</code>}<div className="flex gap-2"><button type="button" onClick={() => generateCode(owner.rosterId)} className="tool-command px-3 py-2">{owner.hasCode ? "Regenerate" : "Generate"}</button>{owner.hasCode && <button type="button" onClick={() => revokeCode(owner.rosterId)} className="tool-command tool-command--danger px-3 py-2">Revoke</button>}</div></div>)}</div></div>
        )}
      </div>
    </div>
  );
}
