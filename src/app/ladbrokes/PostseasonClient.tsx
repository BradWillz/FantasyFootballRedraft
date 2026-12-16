"use client";

import { useEffect, useRef, useState } from "react";
import type { PostseasonBrackets, PostseasonEntry, PostseasonStructure, PostseasonTeam } from "@/lib/ladbrokes-postseason";
import type { Predictions, RawBracketMatch, Tournament } from "@/lib/ladbrokes-postseason-bracket";
import TournamentBracket from "./TournamentBracket";
import { downloadBracket } from "./export-bracket";
import styles from "./postseason.module.css";

type Revealed = { rosterId: number; brackets: PostseasonBrackets; submittedAt: string; championship: { points: number; correct: number }; poop: { points: number; correct: number } };
type State = {
  season: string; seasons: string[]; user: { rosterId: number; displayName: string } | null; isAdmin: boolean;
  structure?: PostseasonStructure; ownEntry?: PostseasonEntry | null; revealed?: Revealed[] | null;
  statuses?: Array<{ rosterId: number; submitted: boolean }>; actual?: Record<Tournament, Predictions>;
  deadline?: string | null; deadlineError?: string | null; unavailable?: string; canEdit?: boolean;
  deadlineAudit?: Array<{ previous: string | null; deadline: string; changedAt: string }>;
  placements?: Record<Tournament, RawBracketMatch[]>;
};
type AccessOwner = { rosterId: number; displayName: string; hasCode: boolean };
type Tab = "mine" | "league" | "verdict" | "leaderboard" | "access";
const empty = (): PostseasonBrackets => ({ championship: {}, poop: {} });

function TeamFace({ team }: { team?: PostseasonTeam }) {
  if (!team?.avatar) return <span className={styles.faceFallback} aria-hidden="true">{team?.team.slice(0, 1) ?? "?"}</span>;
  return <img className={styles.face} src={team.avatar} alt="" onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} />;
}

export default function PostseasonClient({ onRegularSeason }: { onRegularSeason: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab>("mine");
  const [tournament, setTournament] = useState<Tournament>("championship");
  const [mode, setMode] = useState<"full" | "rounds">("full");
  const [brackets, setBrackets] = useState<PostseasonBrackets>(empty);
  const [viewActual, setViewActual] = useState(false);
  const [selectedManager, setSelectedManager] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [owners, setOwners] = useState<AccessOwner[]>([]);
  const [newCodes, setNewCodes] = useState<Record<number, string>>({});
  const [override, setOverride] = useState("");
  const [championshipSeeds, setChampionshipSeeds] = useState("");
  const [poopSeeds, setPoopSeeds] = useState("");
  const revision = useRef(0);
  const saveFailed = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const load = async (season?: string) => {
    const response = await fetch(`/api/ladbrokes/postseason${season ? `?season=${encodeURIComponent(season)}` : ""}`, { cache: "no-store" });
    const result = await response.json() as State & { error?: string };
    if (!response.ok) throw new Error(result.error || "Unable to load the postseason");
    setState(result);
    setBrackets(result.ownEntry?.brackets ?? empty());
    revision.current = result.ownEntry?.revision ?? 0;
    saveFailed.current = false;
    setSelectedManager(result.user?.rosterId ?? null);
    setError("");
  };
  useEffect(() => {
    const startup = setTimeout(() => void load().catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to load postseason")), 0);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearTimeout(startup); clearInterval(timer); };
  }, []);

  const signIn = async () => {
    if (!state) return;
    const response = await fetch("/api/ladbrokes/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, season: state.season }) });
    if (!response.ok) return setError("That access code was not accepted.");
    setCode("");
    await load(state.season);
  };
  const signOut = async () => {
    await queue.current;
    await fetch("/api/ladbrokes/session", { method: "DELETE" });
    await load(state?.season);
  };
  const saveDraft = (next: PostseasonBrackets) => {
    setBrackets(next);
    if (!state?.structure || !state.canEdit) return;
    const season = state.season;
    const version = state.structure.version;
    queue.current = queue.current.then(async () => {
      if (saveFailed.current) return;
      const response = await fetch("/api/ladbrokes/postseason", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ season, version, revision: revision.current, brackets: next }) });
      const result = await response.json() as { entry?: PostseasonEntry; error?: string };
      if (!response.ok || !result.entry) throw new Error(result.error || "Unable to save draft");
      revision.current = result.entry.revision;
      setNotice("Draft saved privately");
    }).catch((err: unknown) => {
      saveFailed.current = true;
      setError(err instanceof Error ? err.message : "Unable to save draft");
    });
  };
  const submit = async () => {
    if (!state?.structure) return;
    await queue.current;
    if (saveFailed.current) return;
    const response = await fetch("/api/ladbrokes/postseason", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ season: state.season, version: state.structure.version, revision: revision.current, brackets }) });
    const result = await response.json() as { error?: string };
    if (!response.ok) return setError(result.error || "Unable to submit brackets");
    setModal(false);
    await load(state.season);
    setNotice("Your brackets are locked. League predictions are now available.");
  };
  const loadAccess = async () => {
    const response = await fetch("/api/ladbrokes/access", { cache: "no-store" });
    if (!response.ok) return setError("Unable to load access codes");
    setOwners((await response.json()).owners);
  };
  const changeCode = async (rosterId: number, revoke: boolean) => {
    if (revoke && !confirm("Revoke this manager's access code?")) return;
    const response = await fetch("/api/ladbrokes/access", { method: revoke ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rosterId }) });
    const result = await response.json();
    if (!response.ok) return setError(result.error || "Unable to update access code");
    setNewCodes((current) => ({ ...current, [rosterId]: revoke ? "" : result.code }));
    await loadAccess();
  };
  const changeDeadline = async () => {
    if (!override || !confirm("Change the postseason deadline? This is recorded and may reopen submissions.")) return;
    const response = await fetch("/api/ladbrokes/postseason", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deadline: new Date(override).toISOString(), confirmed: true }) });
    const result = await response.json();
    if (!response.ok) return setError(result.error || "Unable to change deadline");
    await load(state?.season);
    setNotice("Deadline override recorded.");
  };
  const confirmSeeds = async () => {
    if (!confirm("Confirm these Sleeper seed orders? The tournament structure will be locked.")) return;
    const parse = (value: string) => value.split(",").map((part) => Number(part.trim()));
    const response = await fetch("/api/ladbrokes/postseason", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ season: state?.season, confirmed: true, seedOrders: { championship: parse(championshipSeeds), poop: parse(poopSeeds) } }) });
    const result = await response.json() as { error?: string };
    if (!response.ok) return setError(result.error || "Unable to confirm seeds");
    await load(state?.season);
  };

  if (!state) return <div className={styles.content} role={error ? "alert" : "status"}>{error || "Loading the postseason..."}</div>;
  const structure = state.structure;
  const submittedCount = state.statuses?.filter((item) => item.submitted).length ?? 0;
  const remaining = state.deadline && now !== null ? Math.max(0, Date.parse(state.deadline) - now) : 0;
  const countdown = !state.deadline ? "Unavailable" : now === null ? "Loading" : remaining === 0 ? "Closed" : `${Math.floor(remaining / 86400000)}d ${Math.floor(remaining / 3600000) % 24}h ${Math.floor(remaining / 60000) % 60}m ${Math.floor(remaining / 1000) % 60}s`;
  const deadlineLabel = state.deadline ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" }).format(new Date(state.deadline)) + " UK" : "Unavailable";
  const teamName = (id: number | undefined) => structure?.teams.find((team) => team.rosterId === id)?.team ?? "Not selected";
  const champion = (picks: Predictions, type: Tournament) => structure?.tournaments[type].matches.find((match) => match.round === 3)?.id;
  const total = Object.keys(brackets.championship).length + Object.keys(brackets.poop).length;
  const finalC = champion(brackets.championship, "championship");
  const finalP = champion(brackets.poop, "poop");
  const submitted = Boolean(state.ownEntry?.submittedAt);
  const shown = tab === "league" ? state.revealed?.find((entry) => entry.rosterId === selectedManager)?.brackets : brackets;
  const shownPicks = viewActual ? state.actual?.[tournament] ?? {} : shown?.[tournament] ?? {};
  const ranked = [...(state.revealed ?? [])].sort((a, b) => b.championship.points + b.poop.points - a.championship.points - a.poop.points);
  const tournamentDone = structure && state.actual && (["championship", "poop"] as const).every((type) => Object.keys(state.actual![type]).length === structure.tournaments[type].matches.length);

  return <div className={styles.shell}>
    <header className={styles.header}><h1>Ladbrokes<span>The Postseason Special</span></h1><p>Two tournaments. Twelve managers. One immortal. One absolute disgrace.</p><p>Predict the road to the Championship and the unfortunate journey to the Poop Bowl.</p></header>
    <div className={styles.status}><span>SEASON <strong>{state.season}</strong></span><span>DEADLINE <strong>{deadlineLabel}</strong></span><span>COUNTDOWN <strong>{countdown}</strong></span><span>SUBMITTED <strong>{submittedCount}/{structure?.teams.length ?? 12}</strong></span><span>YOUR STATUS <strong>{!state.user ? "Sign in" : submitted ? "Locked" : "Not submitted"}</strong></span></div>
    <nav className={styles.nav} aria-label="Postseason navigation">
      {([["mine", "My Brackets"], ["league", "League Predictions"], ["verdict", "The People's Verdict"], ["leaderboard", "Leaderboard"]] as const).map(([id, label]) => <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>{label}</button>)}
      <button type="button" onClick={onRegularSeason}>Regular Season Results</button>
      {state.isAdmin && <button type="button" aria-current={tab === "access" ? "page" : undefined} onClick={() => { setTab("access"); void loadAccess(); }}>Commissioner</button>}
    </nav>
    <main className={styles.content}>
      {state.seasons.length > 1 && <label>Season <select className={styles.field} value={state.season} onChange={(event) => { void load(event.target.value).catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to load season")); }}>{state.seasons.map((season) => <option key={season}>{season}</option>)}</select></label>}
      {error && <p role="alert" className={styles.error}>{error}</p>}{notice && <p role="status" className={styles.success}>{notice}</p>}
      {state.deadlineError && <p role="alert" className={styles.error}>Schedule unavailable: {state.deadlineError}. Submissions are disabled.</p>}
      {state.unavailable && <p className={styles.muted}>{state.unavailable}</p>}
      {structure && <p className={styles.muted}>Poop Bowl projections follow the losing teams. Later rounds settle only when Sleeper confirms the commissioner-adjusted loser-path fixtures.</p>}
      {structure && state.user && <button type="button" className={styles.button} onClick={() => void signOut()}>Sign out {state.user.displayName}</button>}
      {tab === "mine" && !state.user && <section className={styles.block}><h2>Private entry</h2><p className={styles.muted}>Use your existing Ladbrokes access code to save both brackets.</p><input className={styles.field} type="password" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Personal access code" /><div><button type="button" className={styles.button} disabled={!code.trim()} onClick={() => void signIn().catch((err: unknown) => setError(err instanceof Error ? err.message : "Sign-in failed"))}>Open my brackets</button></div></section>}
      {structure && tab === "mine" && state.user && <div className={styles.block}><p>Championship {Object.keys(brackets.championship).length}/5 · Poop Bowl {Object.keys(brackets.poop).length}/5 · Overall {total}/10</p>{state.canEdit && <button type="button" className={styles.button} onClick={() => saveDraft({ ...brackets, [tournament]: {} })}>Reset {tournament === "poop" ? "Poop Bowl" : "Championship"}</button>}</div>}
      {structure && (tab === "mine" && state.user || tab === "league" && state.revealed) && <>
        {tab === "league" && <label>Manager <select className={styles.field} value={selectedManager ?? ""} onChange={(event) => setSelectedManager(Number(event.target.value))}>{state.revealed?.map((entry) => <option key={entry.rosterId} value={entry.rosterId}>{structure.teams.find((team) => team.rosterId === entry.rosterId)?.manager}</option>)}</select></label>}
        <div className={styles.switcher}><button type="button" aria-pressed={tournament === "championship"} onClick={() => setTournament("championship")}>The Championship</button><button type="button" aria-pressed={tournament === "poop"} onClick={() => setTournament("poop")}>The Poop Bowl</button><button type="button" aria-pressed={mode === "full"} onClick={() => setMode("full")}>Full bracket</button><button type="button" aria-pressed={mode === "rounds"} onClick={() => setMode("rounds")}>Round by round</button><button type="button" aria-pressed={!viewActual} onClick={() => setViewActual(false)}>Predictions</button><button type="button" aria-pressed={viewActual} onClick={() => setViewActual(true)}>Actual results</button></div>
        <TournamentBracket tournament={tournament} structure={structure.tournaments[tournament]} teams={structure.teams} picks={shownPicks} actual={state.actual?.[tournament] ?? {}} editable={tab === "mine" && Boolean(state.canEdit) && !viewActual} mode={mode} onChange={(picks) => saveDraft({ ...brackets, [tournament]: picks })} />
        {!!state.placements?.[tournament].length && <details className={styles.block}><summary>Other placement games</summary>{state.placements[tournament].map((match) => <p key={match.m} className={styles.muted}>Week {structure.startWeek - 1 + match.r} · {match.p === 3 ? "Third place" : match.p === 5 ? "Fifth place" : `Place ${match.p}`} · {match.t1 ? teamName(match.t1) : "Awaiting team"} vs {match.t2 ? teamName(match.t2) : "Awaiting team"}</p>)}</details>}
        {!viewActual && Object.keys(shownPicks).length === 5 && <button type="button" className={styles.button} onClick={() => { const manager = structure.teams.find((team) => team.rosterId === (tab === "league" ? selectedManager : state.user?.rosterId))?.manager ?? "Manager"; void downloadBracket(state.season, manager, tournament, structure.tournaments[tournament], structure.teams, shownPicks).then((missing) => setNotice(missing ? `Bracket downloaded; ${missing} avatars were unavailable.` : "Bracket downloaded.")).catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to download bracket")); }}>Download bracket</button>}
        {tab === "mine" && state.canEdit && <button type="button" className={styles.button} disabled={total !== 10} onClick={() => setModal(true)}>Lock in my brackets</button>}
      </>}
      {structure && tab === "league" && <section className={styles.block}>
        <h2>League Predictions</h2>
        {!state.revealed && <p className={styles.muted}>Submit both brackets to unlock everyone&apos;s predictions.</p>}
        <div className={styles.scrollTable}><table className={styles.table}><thead><tr><th>Manager</th><th>Status</th>{state.revealed && <><th>Champion</th><th>Poop Bowl</th><th>Brackets</th></>}</tr></thead><tbody>
          {structure.teams.map((team) => {
            const entry = state.revealed?.find((item) => item.rosterId === team.rosterId);
            const championshipId = entry?.brackets.championship[String(champion(entry.brackets.championship, "championship"))];
            const poopId = entry?.brackets.poop[String(champion(entry.brackets.poop, "poop"))];
            return <tr key={team.rosterId}><td><TeamFace team={team}/>{team.manager}<br/><small>{team.team}</small></td><td>{state.statuses?.find((item) => item.rosterId === team.rosterId)?.submitted ? "Submitted" : "Awaiting submission"}</td>{state.revealed && <><td>{entry && <><TeamFace team={structure.teams.find((item) => item.rosterId === championshipId)}/>{teamName(championshipId)}</>}</td><td>{entry && <><TeamFace team={structure.teams.find((item) => item.rosterId === poopId)}/>{teamName(poopId)}</>}</td><td>{entry && <button className={styles.button} onClick={() => setSelectedManager(team.rosterId)}>View brackets</button>}</td></>}</tr>;
          })}
        </tbody></table></div>
      </section>}
      {structure && tab === "verdict" && <section className={styles.block}>
        <h2>The People&apos;s Verdict</h2>
        {!state.revealed ? <p className={styles.muted}>Submit both brackets to unlock the verdict.</p> : (["championship", "poop"] as const).map((type) => {
          const standings = structure.tournaments[type].participants.map((id) => {
            const voters = state.revealed!.filter((entry) => entry.brackets[type][String(champion(entry.brackets[type], type))] === id);
            return { id, voters };
          }).sort((a, b) => b.voters.length - a.voters.length);
          const top = standings[0].voters.length;
          const selfVoters = state.revealed!.filter((entry) => entry.brackets[type][String(champion(entry.brackets[type], type))] === entry.rosterId);
          return <div key={type}><h3>{type === "poop" ? "Poop Bowl favourites" : "Championship favourites"}</h3>
            <p className={styles.muted}>{type === "poop" ? "Public enemy number two" : "The people's champion"}: {standings.filter((entry) => entry.voters.length === top).map((entry) => teamName(entry.id)).join(" & ")}{top === state.revealed!.length ? " · Unanimous verdict" : ""}</p>
            <p className={styles.muted}>{type === "poop" ? "A moment of self-awareness" : "Delusions of grandeur"}: {selfVoters.map((entry) => structure.teams.find((team) => team.rosterId === entry.rosterId)?.manager).join(", ") || "None"}</p>
            {type === "championship" && <p className={styles.muted}>Zero faith: {standings.filter((entry) => !entry.voters.length).map((entry) => teamName(entry.id)).join(", ") || "None"}</p>}
            <div className={styles.ranking}>{standings.map(({ id, voters }) => <details key={id}><summary><strong><TeamFace team={structure.teams.find((team) => team.rosterId === id)}/>{teamName(id)}</strong><span>{voters.length} of {state.revealed!.length} · {(voters.length / state.revealed!.length * 100).toFixed(1)}%</span></summary><div className={`${styles.bar} ${type === "poop" ? styles.barPoop : ""}`}><span style={{ width: `${voters.length / state.revealed!.length * 100}%` }}/></div><p>Predicted by: {voters.map((entry) => structure.teams.find((team) => team.rosterId === entry.rosterId)?.manager).join(", ") || "Nobody yet"}</p></details>)}</div>
          </div>;
        })}
      </section>}
      {structure && tab === "leaderboard" && <section className={styles.block}>
        <h2>Postseason leaderboard</h2>
        {!state.revealed ? <p className={styles.muted}>Submit both brackets to unlock the leaderboard.</p> : <div className={styles.scrollTable}><table className={styles.table}><thead><tr><th>Position</th><th>Manager</th><th>Championship</th><th>Poop Bowl</th><th>Total</th><th>Correct</th></tr></thead><tbody>{ranked.map((entry) => {
          const points = entry.championship.points + entry.poop.points;
          const position = ranked.findIndex((other) => other.championship.points + other.poop.points === points) + 1;
          const team = structure.teams.find((item) => item.rosterId === entry.rosterId);
          return <tr key={entry.rosterId}><td>{position}</td><td><TeamFace team={team}/>{team?.manager}</td><td>{entry.championship.points}</td><td>{entry.poop.points}</td><td>{points}/20</td><td>{entry.championship.correct + entry.poop.correct}</td></tr>;
        })}</tbody></table>{tournamentDone && ranked[0] && <p className={styles.success}>Postseason prediction {ranked.filter((entry) => entry.championship.points + entry.poop.points === ranked[0].championship.points + ranked[0].poop.points).length > 1 ? "champions" : "champion"}: {ranked.filter((entry) => entry.championship.points + entry.poop.points === ranked[0].championship.points + ranked[0].poop.points).map((entry) => structure.teams.find((team) => team.rosterId === entry.rosterId)?.manager).join(" & ")}</p>}</div>}
      </section>}
      {tab === "access" && state.isAdmin && <section className={styles.block}><h2>Commissioner</h2><p className={styles.muted}>Codes are displayed once. Send them privately.</p>{owners.map((owner) => <p key={owner.rosterId}>{owner.displayName} (roster {owner.rosterId}) · {owner.hasCode ? "Active" : "No code"} {newCodes[owner.rosterId] && <code>{newCodes[owner.rosterId]}</code>} <button className={styles.button} onClick={() => void changeCode(owner.rosterId, false)}>Generate</button> {owner.hasCode && <button className={styles.button} onClick={() => void changeCode(owner.rosterId, true)}>Revoke</button>}</p>)}{!structure && state.unavailable?.includes("Reseeding") && <div><h3>Confirm reseeding</h3><p className={styles.muted}>Enter each tournament&apos;s six confirmed roster IDs in seed order, strongest first, separated by commas.</p><label>Championship seeds<input className={styles.field} value={championshipSeeds} onChange={(event) => setChampionshipSeeds(event.target.value)} /></label><label>Poop Bowl seeds<input className={styles.field} value={poopSeeds} onChange={(event) => setPoopSeeds(event.target.value)} /></label><button className={styles.button} onClick={() => void confirmSeeds()}>Confirm bracket</button></div>}<h3>Deadline override</h3><input className={styles.field} type="datetime-local" value={override} onChange={(event) => setOverride(event.target.value)}/><button className={styles.button} onClick={() => void changeDeadline()}>Change deadline</button>{state.deadlineAudit?.map((item, index) => <p key={index} className={styles.muted}>{item.changedAt}: {item.previous ?? "Schedule"} → {item.deadline}</p>)}</section>}
      {modal && <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="postseason-confirm"><div className={styles.modal}><h2 id="postseason-confirm">Lock in my brackets</h2><p>League champion: <TeamFace team={structure?.teams.find((team) => team.rosterId === brackets.championship[String(finalC)])}/><strong>{teamName(brackets.championship[String(finalC)])}</strong><br/>Poop Bowl champion: <TeamFace team={structure?.teams.find((team) => team.rosterId === brackets.poop[String(finalP)])}/><strong>{teamName(brackets.poop[String(finalP)])}</strong><br/>{total}/10 predictions · Deadline {deadlineLabel}</p><p>Once submitted, your predictions are final. You&apos;ll unlock everyone else&apos;s submitted brackets, but you won&apos;t be able to change yours.</p><div className={styles.switcher}><button type="button" onClick={() => setModal(false)}>Go back</button><button type="button" onClick={() => void submit()}>Confirm and lock</button></div></div></div>}
    </main>
  </div>;
}
