import type { Metadata } from "next";
import Link from "next/link";
import { REDRAFT_SEASON, SLEEPER_LEAGUE_ID } from "@/lib/config";
import { validInjuryWeek } from "@/lib/injury-data";
import { injuryWeekReport, listSavedInjuryWeeks, readInjuryWeek } from "@/lib/injury-ingestion";
import { hasSharedRedis } from "@/lib/shared-store";
import styles from "./report.module.css";

export const metadata: Metadata = {
  title: "The Injury Report",
  description: "Weekly NFL injury reports with PlayStation Redraft roster and draft context.",
};
export const dynamic = "force-dynamic";

async function loadReport(requestedWeek: number | null) {
  if (!hasSharedRedis()) return { weeks: [], report: null, state: "disabled" as const };
  try {
    const weeks = await listSavedInjuryWeeks(SLEEPER_LEAGUE_ID, REDRAFT_SEASON);
    const week = requestedWeek ?? weeks[0];
    const snapshot = week && weeks.includes(week) ? await readInjuryWeek(SLEEPER_LEAGUE_ID, REDRAFT_SEASON, week) : null;
    return { weeks, report: snapshot ? injuryWeekReport(snapshot) : null, state: "ready" as const };
  } catch (error) {
    console.error("[injury] Public Redraft report read failed", error);
    return { weeks: [], report: null, state: "unavailable" as const };
  }
}

const updated = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export default async function InjuryReportPage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const { week: rawWeek } = await searchParams;
  const requestedWeek = typeof rawWeek === "string" && validInjuryWeek(Number(rawWeek)) ? Number(rawWeek) : null;
  const { weeks, report, state } = await loadReport(requestedWeek);
  const rows = report?.rows.filter((row) => row.inLatestFeed).sort((a, b) => a.name.localeCompare(b.name)) ?? [];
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
        <p>Designations come from weekly NFL reports. They do not prove a player missed a game. Kickoff ownership, injury exits and impact rankings are not yet verified.</p>
      </aside>

      {weeks.length > 0 && <nav aria-label="Saved report weeks" className={styles.weeks}>
        {weeks.map((week) => <Link key={week} href={`?week=${week}`} aria-current={report?.week === week ? "page" : undefined}>Week {week}</Link>)}
      </nav>}

      {!report ? <section className={styles.empty}>
        <h2>{state === "unavailable" ? "The saved reports couldn’t be loaded" : "No report available yet"}</h2>
        <p>{state === "unavailable" ? "Please try again later."
          : state === "disabled" ? "The injury report storage isn’t configured."
          : requestedWeek !== null ? `Week ${requestedWeek} hasn’t been imported. Choose a saved week above if one is available.`
          : "The first report will appear after a successful refresh. No saved data doesn’t mean there were no injuries."}</p>
      </section> : <>
        <section className={styles.overview} aria-label="Week coverage">
          <div><span>Players listed</span><strong>{listedPlayers}</strong><small>Matched to Redraft player records</small></div>
          <div><span>Unmatched player IDs</span><strong>{report.coverage.unmatchedPlayers}</strong><small>Of {report.coverage.candidatePlayers} Redraft candidates</small></div>
          <div><span>Weekly matchup rosters</span><strong>{report.coverage.matchupRosters}</strong><small>{report.coverage.completeMatchupRosters ? "Full matchup roster coverage" : "Partial matchup roster coverage"}</small></div>
        </section>

        <section className={styles.tracker} aria-labelledby="tracker-heading">
          <p className="eyebrow">Player tracker</p>
          <h2 id="tracker-heading">On the report</h2>
          {rows.length ? <div className={styles.tableWrap} role="region" aria-label="Scrollable player tracker" tabIndex={0}>
            <table>
              <thead><tr>{["Player", "Injury reported", "Game designation", "Sleeper matchup roster", "Draft pick"].map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
              <tbody>{rows.map((row, index) => <tr key={`${row.playerId}:${index}`}>
                <th scope="row">{row.name}<small>{[row.position, row.team].filter(Boolean).join(" / ")}</small></th>
                <td>{[row.primary, row.secondary].filter(Boolean).join(" / ")}</td>
                <td><span className={styles.status} data-status={row.status}>{row.status === "UNKNOWN" ? "Not reported" : row.status}</span></td>
                <td>{row.weeklyRoster ? `Roster ${row.weeklyRoster.rosterId}${row.weeklyRoster.starter === true ? " / Starter" : row.weeklyRoster.starter === false ? " / Bench" : ""}` : "Unknown"}</td>
                <td>{row.draft ? `Round ${row.draft.round} / #${row.draft.pick_no} overall` : "Unknown"}</td>
              </tr>)}</tbody>
            </table>
          </div> : <p>No players matched the latest reports for this week. Coverage gaps can still exist.</p>}
          <p className={styles.source}>Source: <a href={report.sourceUrl}>nflverse injury archive</a>. Roster context reflects the weekly Sleeper matchup, not the player&apos;s owner at kickoff.
            {previouslyListed > 0 && ` ${previouslyListed} earlier observations for this week are retained but no longer appear in the latest feed.`}
          </p>
        </section>
      </>}
    </main>
  );
}
