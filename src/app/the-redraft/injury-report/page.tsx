import type { Metadata } from "next";
import Link from "next/link";
import { REDRAFT_SEASON, SLEEPER_LEAGUE_ID } from "@/lib/config";
import { validInjuryWeek } from "@/lib/injury-data";
import { compareWeeklyInjuries, injuryHistory, ruledOutPlayers } from "@/lib/injury-history";
import { injuryWeekReport, listSavedInjuryWeeks, readInjuryWeek } from "@/lib/injury-ingestion";
import { hasSharedRedis } from "@/lib/shared-store";
import styles from "./report.module.css";

export const metadata: Metadata = {
  title: "The Injury Report",
  description: "Weekly NFL injury reports with PlayStation Redraft roster and draft context.",
};
export const dynamic = "force-dynamic";

async function loadReport(requestedWeek: number | null) {
  if (!hasSharedRedis()) return { weeks: [], snapshot: null, history: injuryHistory([]), state: "disabled" as const };
  try {
    const weeks = await listSavedInjuryWeeks(SLEEPER_LEAGUE_ID, REDRAFT_SEASON);
    const week = requestedWeek ?? weeks[0];
    const snapshots = (await Promise.all(weeks.filter((saved) => week !== undefined && saved <= week)
      .map((saved) => readInjuryWeek(SLEEPER_LEAGUE_ID, REDRAFT_SEASON, saved)))).filter((snapshot) => snapshot !== null);
    return { weeks, snapshot: snapshots.find((snapshot) => snapshot.week === week) ?? null, history: injuryHistory(snapshots), state: "ready" as const };
  } catch (error) {
    console.error("[injury] Public Redraft report read failed", error);
    return { weeks: [], snapshot: null, history: injuryHistory([]), state: "unavailable" as const };
  }
}

const updated = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export default async function InjuryReportPage({ searchParams }: { searchParams: Promise<{ week?: string | string[]; status?: string; rank?: string }> }) {
  const { week: rawWeek, status, rank } = await searchParams;
  const requestedWeek = typeof rawWeek === "string" && validInjuryWeek(Number(rawWeek)) ? Number(rawWeek) : null;
  const { weeks, snapshot, history, state } = await loadReport(requestedWeek);
  const report = snapshot ? injuryWeekReport(snapshot) : null;
  const allRows = report?.rows.filter((row) => row.inLatestFeed).sort(compareWeeklyInjuries) ?? [];
  const outRows = ruledOutPlayers(allRows).sort(compareWeeklyInjuries);
  const rows = status === "all" ? allRows : outRows;
  const teams = [...history.teams].sort((a, b) => (rank === "draft" ? b.draftExposure - a.draftExposure : b.outs - a.outs)
    || b.outs - a.outs || b.draftExposure - a.draftExposure || a.name.localeCompare(b.name));
  const href = (week: number | null, show = status === "all", draft = rank === "draft") => {
    const params = new URLSearchParams();
    if (week !== null) params.set("week", String(week));
    if (show) params.set("status", "all");
    if (draft) params.set("rank", "draft");
    return `/the-redraft/injury-report${params.size ? `?${params}` : ""}`;
  };
  const previouslyListed = report?.rows.filter((row) => !row.inLatestFeed).length ?? 0;
  const listedPlayers = new Set(rows.map((row) => row.playerId)).size;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/the-redraft" className="home-link">← Redraft headquarters</Link>
        <div className={styles.title}>
          <div>
            <p className="eyebrow">PlayStation Redraft / The medical room</p>
            <h1>The Injury <span>Report.</span></h1>
            <p>Weekly NFL injury designations, with Redraft lineup and draft context.</p>
          </div>
          <div className={styles.period}>
            <strong>{REDRAFT_SEASON} regular season{report ? ` / Week ${report.week}` : ""}</strong>
            {report && <time dateTime={report.refreshedAt}>Last saved: {updated.format(new Date(report.refreshedAt))} UTC</time>}
          </div>
        </div>
      </header>

      <aside className={styles.notice}>
        <strong>What this report can verify</strong>
        <p>We match archived NFL injury designations to the players on each week&apos;s Sleeper roster and to their Redraft picks. An Out designation is not the same as a confirmed game missed.</p>
      </aside>

      {weeks.length > 0 && <nav aria-label="Saved report weeks" className={styles.weeks}>
        {weeks.map((week) => <Link key={week} href={href(week)} aria-current={report?.week === week ? "page" : undefined}>Week {week}</Link>)}
      </nav>}

      {!report ? <section className={styles.empty}>
        <h2>{state === "unavailable" ? "The saved reports couldn’t be loaded" : "No report available yet"}</h2>
        <p>{state === "unavailable" ? "Please try again later."
          : state === "disabled" ? "The injury report storage isn’t configured."
          : requestedWeek !== null ? `Week ${requestedWeek} hasn’t been imported. Choose a saved week above if one is available.`
          : "The first report will appear after a successful refresh. No saved data doesn’t mean there were no injuries."}</p>
      </section> : <>
        <section className={styles.overview} aria-label="Week coverage">
          <div><span>Ruled out in Week {report.week}</span><strong>{outRows.length}</strong><small>{outRows.filter((row) => row.weeklyRoster).length} on saved matchup rosters</small></div>
          <div><span>Players listed</span><strong>{listedPlayers}</strong><small>In the archived weekly feed</small></div>
          <div><span>Unmatched player IDs</span><strong>{report.coverage.unmatchedPlayers}</strong><small>Of {report.coverage.candidatePlayers} Redraft candidates</small></div>
          <div><span>Weekly matchup rosters</span><strong>{report.coverage.matchupRosters}</strong><small>{report.coverage.completeMatchupRosters ? "Full matchup roster coverage" : "Partial matchup roster coverage"}</small></div>
        </section>

        <section className={styles.tracker} aria-labelledby="leaderboard-heading">
          <p className="eyebrow">From Week 1 through Week {report.week}</p>
          <h2 id="leaderboard-heading">Who&apos;s been hit hardest?</h2>
          <p className={styles.source}>{history.byWeek.length} of {report.week} weeks imported. {history.unmatchedOuts > 0 && `${history.unmatchedOuts} player-weeks marked Out could not be assigned to one matchup roster. `}Rankings cover observed designations only.</p>
          <nav className={styles.weeks} aria-label="Leaderboard sort">
            <Link href={href(requestedWeek, status === "all", false)} aria-current={rank !== "draft" ? "true" : undefined}>Sort by Out designations</Link>
            <Link href={href(requestedWeek, status === "all", true)} aria-current={rank === "draft" ? "true" : undefined}>Sort by draft capital</Link>
          </nav>
          <div className={styles.tableWrap} role="region" aria-label="Scrollable injury leaderboard" tabIndex={0}>
            <table>
              <thead><tr>{["Fantasy team", "Out player-weeks", "Unique players", "Listed starters", "Top-36 pick weeks", "Draft capital exposure"].map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
              <tbody>{teams.map((team) => <tr key={team.id}>
                <th scope="row">{team.name}</th><td>{team.outs}</td><td>{team.uniquePlayers}</td><td>{team.starterOuts}</td>
                <td>{team.top36Outs}</td><td>{team.draftExposure.toLocaleString("en-GB")}{team.unknownDrafts > 0 && <small>{team.unknownDrafts} without verified picks</small>}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className={styles.source}>One Out designation per player per week; repeated weeks count separately. Draft capital exposure weights each such week by verified draft round (5 for Round 1 down to 1 from Round 9). It&apos;s not fantasy points or confirmed draft capital lost.</p>
        </section>

        <section className={styles.tracker} aria-labelledby="tracker-heading">
          <p className="eyebrow">Player tracker</p>
          <h2 id="tracker-heading">{status === "all" ? "On the report" : "Who was ruled out?"}</h2>
          <nav className={styles.weeks} aria-label="Designation filter">
            <Link href={href(requestedWeek, false)} aria-current={status !== "all" ? "true" : undefined}>Ruled out</Link>
            <Link href={href(requestedWeek, true)} aria-current={status === "all" ? "true" : undefined}>All designations</Link>
          </nav>
          {rows.length ? <div className={styles.tableWrap} role="region" aria-label="Scrollable player tracker" tabIndex={0}>
            <table>
              <thead><tr>{["Player", "Injury reported", "Game designation", "Sleeper matchup roster", "Draft pick"].map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
              <tbody>{rows.map((row, index) => <tr key={`${row.playerId}:${index}`}>
                <th scope="row">{row.name}<small>{[row.position, row.team].filter(Boolean).join(" / ")}</small></th>
                <td>{[row.primary, row.secondary].filter(Boolean).join(" / ")}</td>
                <td><span className={styles.status} data-status={row.status}>{row.status === "UNKNOWN" ? "Not reported" : row.status}</span></td>
                <td>{row.weeklyRoster ? `${snapshot?.teamNames?.[row.weeklyRoster.rosterId] ?? `Roster ${row.weeklyRoster.rosterId}`}${row.weeklyRoster.starter === true ? " / Starter" : row.weeklyRoster.starter === false ? " / Bench" : ""}` : "Unknown"}</td>
                <td>{row.draft ? `Round ${row.draft.round} / #${row.draft.pick_no} overall` : "Unknown"}</td>
              </tr>)}</tbody>
            </table>
          </div> : <p>No matching {status === "all" ? "designations" : "Out designations"} in the saved feed. Coverage gaps can still exist.</p>}
          <p className={styles.source}>Source: <a href={report.sourceUrl}>nflverse injury archive</a>. Roster context reflects the weekly Sleeper matchup, not the player&apos;s owner at kickoff.
            {previouslyListed > 0 && ` ${previouslyListed} earlier observations for this week are retained but no longer appear in the latest feed.`}
          </p>
        </section>
      </>}
    </main>
  );
}
