import { parse } from "csv-parse/sync";

export type ReportStatus = "OUT" | "DOUBTFUL" | "QUESTIONABLE" | "UNKNOWN";

export type NflInjuryReport = {
  week: number;
  gsisId: string;
  team: string;
  primary: string | null;
  secondary: string | null;
  status: ReportStatus;
  sourceUpdatedAt: string | null;
};

export type InjuryPlayer = {
  full_name?: string;
  gsis_id?: string | null;
  position?: string;
};

export type WeeklyRoster = { roster_id: number; players: string[] | null; starters: string[] | null };
export type InjuryTransaction = {
  transaction_id: string;
  status: string;
  status_updated: number;
  type: string;
  adds?: Record<string, number> | null;
  drops?: Record<string, number> | null;
};
export type InjuryDraftPick = { player_id: string; roster_id: number | null; round: number; draft_slot: number; pick_no: number };

export function injurySourceUrl(season: number) {
  return `https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_${season}.csv`;
}

export const INJURY_ID_CROSSWALK_URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv";

export function parseInjuryIdCrosswalk(text: string) {
  const rows = parse(text, {
    bom: true,
    columns(headers: string[]) {
      if (!headers.includes("sleeper_id") || !headers.includes("gsis_id")) throw new Error("Unrecognized player ID crosswalk headers.");
      return headers;
    },
    skip_empty_lines: true,
  }) as { sleeper_id: string; gsis_id: string }[];
  const ids = new Map<string, Set<string>>();
  for (const { sleeper_id, gsis_id } of rows) {
    if (!/^\d+$/.test(sleeper_id) || !gsis_id || gsis_id === "NA") continue;
    const matches = ids.get(sleeper_id) ?? new Set<string>();
    matches.add(gsis_id);
    ids.set(sleeper_id, matches);
  }
  if (!ids.size) throw new Error("No usable IDs in player crosswalk.");
  return ids;
}

function injuryLabel(value: string | undefined) {
  const label = value?.trim();
  return label && !/^(?:not injury related\b|rest(?:ing)?(?: player)?$|personal(?: reasons?)?$|suspension$|healthy scratch$|n\/a$|na$)/i.test(label) ? label : null;
}

export function parseNflInjuryReports(text: string, season: number) {
  const coveredWeeks = new Set<number>();
  const rows = new Map<string, NflInjuryReport[]>();
  const parsed = parse(text, {
    bom: true,
    columns(headers: string[]) {
      if (!["season", "week", "gsis_id", "team", "report_primary_injury", "report_status"].every((key) => headers.includes(key))
        || !headers.some((key) => key === "game_type" || key === "season_type")) {
        throw new Error("Unrecognized nflverse injury CSV headers.");
      }
      return headers;
    },
    skip_empty_lines: true,
  }) as Record<string, string>[];

  for (const row of parsed) {
    const week = Number(row.week);
    if (Number(row.season) !== season || (row.season_type || row.game_type) !== "REG" || !validInjuryWeek(week)) continue;
    coveredWeeks.add(week);
    const gsisId = row.gsis_id?.trim();
    const team = row.team?.trim();
    if (!gsisId || !team) continue;
    const reportInjury = injuryLabel(row.report_primary_injury) || injuryLabel(row.report_secondary_injury);
    const primary = injuryLabel(row.report_primary_injury) || injuryLabel(row.practice_primary_injury);
    const secondary = injuryLabel(row.report_secondary_injury) || injuryLabel(row.practice_secondary_injury);
    if (!primary && !secondary) continue;
    const designation = row.report_status?.trim().toUpperCase();
    const status = reportInjury && (designation === "OUT" || designation === "DOUBTFUL" || designation === "QUESTIONABLE") ? designation : "UNKNOWN";
    const records = rows.get(`${week}:${gsisId}`) ?? [];
    const sourceUpdatedAt = row.date_modified?.trim() || null;
    const report: NflInjuryReport = { week, gsisId, team, primary, secondary, status, sourceUpdatedAt };
    if (!records.some((item) => JSON.stringify(item) === JSON.stringify(report))) records.push(report);
    rows.set(`${week}:${gsisId}`, records);
  }
  if (!coveredWeeks.size) throw new Error("No regular-season rows found for the requested NFL season.");
  return { coveredWeeks, rows };
}

export function validInjuryWeek(week: number) {
  return Number.isInteger(week) && week >= 1 && week <= 18;
}

export function weeklyRosterContext(playerId: string, matchups: WeeklyRoster[]) {
  const owners = matchups.filter(({ players, starters }) => players?.includes(playerId) || starters?.includes(playerId));
  if (owners.length !== 1) return null;
  const [owner] = owners;
  return { rosterId: owner.roster_id, starter: owner.starters ? owner.starters.includes(playerId) : null };
}

export function injuryWeekObservations(
  feed: ReturnType<typeof parseNflInjuryReports>,
  week: number,
  players: Record<string, InjuryPlayer>,
  matchups: WeeklyRoster[],
  transactions: InjuryTransaction[],
  draftPicks: InjuryDraftPick[],
  currentRosterPlayers: string[],
  crosswalk: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
) {
  const candidates = new Set([
    ...matchups.flatMap((m) => [...(m.players ?? []), ...(m.starters ?? [])]),
    ...transactions.flatMap((t) => [...Object.keys(t.adds ?? {}), ...Object.keys(t.drops ?? {})]),
    ...draftPicks.map((pick) => pick.player_id),
    ...currentRosterPlayers,
  ].filter((id) => id !== "0" && /^\d+$/.test(id)));
  const ownersByGsis = new Map<string, Set<string>>();
  const idsByPlayer = new Map<string, Set<string>>();
  for (const playerId of new Set([...Object.keys(players), ...crosswalk.keys()])) {
    const matches = new Set(crosswalk.get(playerId));
    const direct = players[playerId]?.gsis_id;
    if (direct) matches.add(direct);
    idsByPlayer.set(playerId, matches);
    for (const gsisId of matches) {
      const owners = ownersByGsis.get(gsisId) ?? new Set<string>();
      owners.add(playerId);
      ownersByGsis.set(gsisId, owners);
    }
  }
  let unmatchedPlayers = 0;
  const observations = [...candidates].sort().flatMap((playerId) => {
    const player = players[playerId];
    const matches = idsByPlayer.get(playerId);
    const gsisId = matches?.size === 1 ? matches.values().next().value : undefined;
    if (!gsisId || ownersByGsis.get(gsisId)?.size !== 1) {
      unmatchedPlayers++;
      return [];
    }
    return (feed.rows.get(`${week}:${gsisId}`) ?? []).map((report) => ({
      ...report, playerId, name: player?.full_name || playerId, position: player?.position || null,
    }));
  });
  return { observations, candidatePlayers: candidates.size, unmatchedPlayers };
}

export type InjuryObservation = ReturnType<typeof injuryWeekObservations>["observations"][number];
