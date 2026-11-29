import { draftWeight } from "./injury-analysis";
import type { InjuryObservation } from "./injury-data";
import { injuryWeekReport, type InjuryWeek } from "./injury-ingestion";

type InjuryRow = ReturnType<typeof injuryWeekReport>["rows"][number];

export function ruledOutPlayers(rows: InjuryRow[]) {
  const grouped = new Map<string, InjuryRow[]>();
  for (const row of rows) {
    if (!row.inLatestFeed) continue;
    const records = grouped.get(row.playerId) ?? [];
    records.push(row);
    grouped.set(row.playerId, records);
  }
  return [...grouped.values()].flatMap((records) => {
    const latest = records.every((row) => row.sourceUpdatedAt && Number.isFinite(Date.parse(row.sourceUpdatedAt)))
      ? Math.max(...records.map((row) => Date.parse(row.sourceUpdatedAt!))) : null;
    const relevant = latest === null ? records : records.filter((row) => Date.parse(row.sourceUpdatedAt!) === latest);
    const hasConflictingStatus = relevant.some((row) => row.status !== "OUT" && row.status !== "UNKNOWN");
    const out = relevant.find((row) => row.status === "OUT");
    return out && !hasConflictingStatus ? [out] : [];
  });
}

export function injuryHistory(snapshots: InjuryWeek[]) {
  const weeks = [...snapshots].sort((a, b) => a.week - b.week);
  const latest = weeks.at(-1);
  if (weeks.some((week) => week.leagueId !== latest?.leagueId || week.season !== latest.season)
    || weeks.length !== new Set(weeks.map((week) => week.week)).size) {
    throw new Error("Injury history requires one snapshot per week from a single league and season.");
  }
  const teams = new Map(weeks.flatMap((week) => week.rosterIds).map((id) => [id, {
    id, name: latest?.teamNames?.[id] ?? `Roster ${id}`, outs: 0, starterOuts: 0, top36Outs: 0, draftExposure: 0,
    unknownDrafts: 0, players: new Set<string>(),
  }]));
  let unmatchedOuts = 0;
  const byWeek = weeks.map((snapshot) => {
    const rows = ruledOutPlayers(injuryWeekReport(snapshot).rows);
    for (const row of rows) {
      const team = row.weeklyRoster && teams.get(row.weeklyRoster.rosterId);
      if (!team) {
        unmatchedOuts++;
        continue;
      }
      team.outs++;
      team.players.add(row.playerId);
      if (row.weeklyRoster?.starter === true) team.starterOuts++;
      if (row.draft && Number.isInteger(row.draft.round) && row.draft.round > 0) {
        team.draftExposure += draftWeight(row.draft.round);
        if (row.draft.pick_no > 0 && row.draft.pick_no <= 36) team.top36Outs++;
      } else {
        team.unknownDrafts++;
      }
    }
    return { week: snapshot.week, outs: rows.length, rosteredOuts: rows.filter((row) => row.weeklyRoster !== null).length };
  });
  return {
    byWeek,
    unmatchedOuts,
    teams: [...teams.values()].map(({ players, ...team }) => ({ ...team, uniquePlayers: players.size })),
  };
}

export function compareWeeklyInjuries(a: InjuryObservation, b: InjuryObservation) {
  const rank = { OUT: 0, DOUBTFUL: 1, QUESTIONABLE: 2, UNKNOWN: 3 };
  return rank[a.status] - rank[b.status] || a.name.localeCompare(b.name);
}

export function injuryRefreshWeeks(lastWeek: number, savedWeeks: number[]) {
  const recent = [lastWeek, lastWeek - 1].filter((week) => week > 0);
  const missing = Array.from({ length: lastWeek }, (_, index) => index + 1)
    .filter((week) => !savedWeeks.includes(week) && !recent.includes(week));
  return [...recent, ...missing, lastWeek - 2].filter((week, index, list) => week > 0 && list.indexOf(week) === index).slice(0, 3);
}
