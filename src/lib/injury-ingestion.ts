import { getAllPlayers, getDraftPicks, getLeague, getLeagueDrafts, getLeagueMatchups, getLeagueRosters, getLeagueTransactions, getLeagueUsers } from "./sleeper";
import { hasSharedRedis, sharedCompareAndSet, sharedExistingKeys, sharedGet } from "./shared-store";
import {
  INJURY_ID_CROSSWALK_URL, injurySourceUrl, injuryWeekObservations, parseInjuryIdCrosswalk, parseNflInjuryReports, validInjuryWeek, weeklyRosterContext,
  type InjuryDraftPick, type InjuryObservation, type InjuryPlayer, type InjuryTransaction, type WeeklyRoster,
} from "./injury-data";

export type InjuryWeek = {
  schemaVersion: 1;
  leagueId: string;
  season: number;
  week: number;
  startedAt: string;
  refreshedAt: string;
  sourceUrl: string;
  rosterIds: number[];
  teamNames?: Record<number, string>;
  matchups: WeeklyRoster[];
  transactions: InjuryTransaction[];
  draftPicks: InjuryDraftPick[];
  observations: InjuryObservation[];
  latestObservations: InjuryObservation[];
  coverage: {
    candidatePlayers: number;
    unmatchedPlayers: number;
    idCrosswalk: "available" | "unavailable";
    matchupRosters: number;
    completeMatchupRosters: boolean;
    completedDrafts: number;
    missedGames: "unverified";
    inGameExits: "unverified";
    kickoffOwnership: "unverified";
  };
};

type WeekContext = {
  startedAt: string;
  feed: ReturnType<typeof parseNflInjuryReports>;
  rosterIds: number[];
  teamNames: Record<number, string>;
  players: Record<string, InjuryPlayer>;
  crosswalk: ReturnType<typeof parseInjuryIdCrosswalk> | null;
  draftPicks: InjuryDraftPick[];
  completedDrafts: number;
  currentRosterPlayersByWeek: (week: number) => string[];
};

type WeekStore = {
  get(key: string): Promise<InjuryWeek | null>;
  compareAndSet(key: string, previous: InjuryWeek | null, next: InjuryWeek): Promise<boolean>;
};

export class InjuryRefreshError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

function injuryWeekKey(leagueId: string, season: number, week: number) {
  if (!/^\d{15,22}$/.test(leagueId) || !Number.isInteger(season) || season < 2009 || season > 2100 || !validInjuryWeek(week)) {
    throw new InjuryRefreshError("Invalid league ID, season or week.", 400);
  }
  return `injury:v1:${leagueId}:${season}:week:${week}`;
}

function injuryStore(): WeekStore {
  if (!hasSharedRedis()) throw new InjuryRefreshError("Shared Redis is required for injury history.", 503);
  return { get: sharedGet, compareAndSet: sharedCompareAndSet };
}

export function readInjuryWeek(leagueId: string, season: number, week: number, store = injuryStore()) {
  return store.get(injuryWeekKey(leagueId, season, week));
}

export async function listSavedInjuryWeeks(leagueId: string, season: number) {
  injuryStore();
  const weeks = Array.from({ length: 18 }, (_, index) => 18 - index);
  const keys = weeks.map((week) => injuryWeekKey(leagueId, season, week));
  const existing = new Set(await sharedExistingKeys(keys));
  return weeks.filter((_, index) => existing.has(keys[index]));
}

export function injuryWeekReport(snapshot: InjuryWeek) {
  const freshRows = new Set(snapshot.latestObservations.map(observationKey));
  const picks = new Map<string, InjuryDraftPick[]>();
  for (const pick of snapshot.draftPicks) {
    picks.set(pick.player_id, [...(picks.get(pick.player_id) ?? []), pick]);
  }
  return {
    leagueId: snapshot.leagueId,
    season: snapshot.season,
    week: snapshot.week,
    refreshedAt: snapshot.refreshedAt,
    sourceUrl: snapshot.sourceUrl,
    coverage: snapshot.coverage,
    rows: snapshot.observations.map((observation) => {
      const matchingPicks = picks.get(observation.playerId);
      return {
        ...observation,
        inLatestFeed: freshRows.has(observationKey(observation)),
        weeklyRoster: weeklyRosterContext(observation.playerId, snapshot.matchups),
        draft: matchingPicks?.length === 1 ? matchingPicks[0] : null,
        confirmedMissedGames: null,
        confirmedInGameExit: null,
      };
    }),
  };
}

async function retrySource<T>(name: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (firstError) {
    console.warn(`[injury] Retrying ${name}`, firstError instanceof Error ? firstError.message : "Source error");
    await new Promise((resolve) => setTimeout(resolve, 750));
    try {
      return await load();
    } catch (cause) {
      throw new Error(`${name} failed after retry.`, { cause });
    }
  }
}

async function loadFeed(season: number) {
  const response = await fetch(injurySourceUrl(season), { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`nflverse returned HTTP ${response.status}`);
  return parseNflInjuryReports(await response.text(), season);
}

async function loadWeekContext(leagueId: string, season: number, currentWeek: number | null): Promise<WeekContext> {
  const startedAt = new Date().toISOString();
  const league: { league_id: string; season: string } = await retrySource("Sleeper league", () => getLeague(leagueId));
  if (league?.league_id !== leagueId || league.season !== String(season)) {
    throw new InjuryRefreshError("The Sleeper league does not match the requested season.", 400);
  }
  const [feed, rosterResponse, draftResponse, players, crosswalk, users] = await Promise.all([
    retrySource("nflverse injury archive", () => loadFeed(season)),
    retrySource("Sleeper rosters", () => getLeagueRosters(leagueId)),
    retrySource("Sleeper drafts", () => getLeagueDrafts(leagueId)),
    retrySource("Sleeper player directory", () => getAllPlayers()),
    retrySource("DynastyProcess player IDs", async () => {
      const response = await fetch(INJURY_ID_CROSSWALK_URL, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error(`DynastyProcess returned HTTP ${response.status}`);
      return parseInjuryIdCrosswalk(await response.text());
    }).catch((error: unknown) => {
      console.warn("[injury] ID crosswalk unavailable; using Sleeper IDs only.", error);
      return null;
    }),
    retrySource("Sleeper league users", async () =>
      arrayFrom<{ user_id: string; display_name?: string; metadata?: { team_name?: string } }>(await getLeagueUsers(leagueId), "users")
    ).catch((error: unknown) => {
      console.warn("[injury] Team names unavailable; showing roster IDs.", error);
      return [];
    }),
  ]);
  const rosters: { roster_id: number; owner_id?: string | null; players?: string[] | null }[] = arrayFrom(rosterResponse, "rosters");
  if (!rosters.length || rosters.some((r) => !Number.isInteger(r?.roster_id))) throw new Error("Sleeper roster IDs are unavailable.");
  const drafts: { draft_id: string; status: string; season: string }[] = arrayFrom(draftResponse, "drafts");
  const completed = drafts.filter(({ season: year, status }) => year === String(season) && status === "complete");
  const draftPicks = (await Promise.all(completed.map(async ({ draft_id }) =>
    retrySource("Sleeper draft picks", async () => arrayFrom<InjuryDraftPick>(await getDraftPicks(draft_id), "draft picks"))
  ))).flat();
  if (!players || typeof players !== "object" || Array.isArray(players) || Object.keys(players).length === 0) {
    throw new Error("Sleeper player directory is unavailable.");
  }
  const usersById = new Map(users.map((user) => [user.user_id, user]));
  const teamNames = Object.fromEntries(rosters.flatMap((roster) => {
    const user = roster.owner_id ? usersById.get(roster.owner_id) : undefined;
    const name = user?.metadata?.team_name?.trim() || user?.display_name?.trim();
    return name ? [[roster.roster_id, name] as const] : [];
  }));
  return {
    startedAt, feed, rosterIds: rosters.map((r) => r.roster_id).sort((a, b) => a - b),
    completedDrafts: completed.length, draftPicks, players, crosswalk, teamNames,
    currentRosterPlayersByWeek: (week) => week === currentWeek ? rosters.flatMap((r) => r.players ?? []) : [],
  };
}

function arrayFrom<T>(value: unknown, source: string): T[] {
  if (!Array.isArray(value)) throw new Error(`Invalid Sleeper ${source} response.`);
  return value;
}

function observationKey(row: InjuryObservation) {
  return JSON.stringify([row.playerId, row.gsisId, row.week, row.team, row.primary, row.secondary, row.status, row.sourceUpdatedAt]);
}

export async function persistInjuryWeek(store: WeekStore, next: InjuryWeek) {
  const key = injuryWeekKey(next.leagueId, next.season, next.week);
  for (let attempt = 0; attempt < 4; attempt++) {
    const previous = await store.get(key);
    if (previous && previous.startedAt >= next.startedAt) return previous;
    if (previous?.coverage.completeMatchupRosters && !next.coverage.completeMatchupRosters) {
      throw new InjuryRefreshError("Sleeper returned incomplete matchup records for a previously covered week.", 502);
    }
    const observations = [...new Map([...(previous?.observations ?? []), ...next.latestObservations]
      .map((row) => [observationKey(row), row])).values()];
    const merged = { ...next, observations, teamNames: { ...previous?.teamNames, ...next.teamNames } };
    if (await store.compareAndSet(key, previous, merged)) return merged;
  }
  throw new InjuryRefreshError("A concurrent injury refresh is in progress. Try again.", 409);
}

export async function refreshInjuryWeeks(
  leagueId: string,
  season: number,
  weeks: number[],
  { currentWeek = null, store = injuryStore() }: { currentWeek?: number | null; store?: WeekStore } = {},
) {
  if (weeks.length < 1 || weeks.length > 3 || new Set(weeks).size !== weeks.length) {
    throw new InjuryRefreshError("Choose one to three distinct weeks per refresh.", 400);
  }
  for (const week of weeks) injuryWeekKey(leagueId, season, week);
  const context = await loadWeekContext(leagueId, season, currentWeek);
  const results = [];
  for (const week of weeks) {
    if (!context.feed.coveredWeeks.has(week)) {
      results.push({ week, status: "unavailable" as const, reason: "nflverse has no report rows for this week." });
      continue;
    }
    try {
      const [matchups, transactions] = await Promise.all([
        retrySource("Sleeper weekly matchups", async () => arrayFrom<WeeklyRoster>(await getLeagueMatchups(leagueId, week), "matchups")),
        retrySource("Sleeper weekly transactions", async () => arrayFrom<InjuryTransaction>(await getLeagueTransactions(leagueId, week), "transactions")),
      ]);
      const completed = [...new Map(transactions.filter((t) => t.status === "complete")
        .map((t) => [t.transaction_id, {
          transaction_id: t.transaction_id, status: t.status, status_updated: t.status_updated,
          type: t.type, adds: t.adds ?? null, drops: t.drops ?? null,
        }])).values()].sort((a, b) => a.status_updated - b.status_updated || a.transaction_id.localeCompare(b.transaction_id));
      const weeklyRosters = matchups.map(({ roster_id, players, starters }) => ({
        roster_id, players: players ?? null, starters: starters ?? null,
      }));
      const { observations, candidatePlayers, unmatchedPlayers } = injuryWeekObservations(
        context.feed, week, context.players, weeklyRosters, completed, context.draftPicks, context.currentRosterPlayersByWeek(week), context.crosswalk ?? undefined,
      );
      const saved = await persistInjuryWeek(store, {
        schemaVersion: 1, leagueId, season, week, startedAt: context.startedAt, refreshedAt: new Date().toISOString(),
        sourceUrl: injurySourceUrl(season), rosterIds: context.rosterIds, teamNames: context.teamNames, matchups: weeklyRosters,
        transactions: completed, draftPicks: context.draftPicks, observations, latestObservations: observations,
        coverage: {
          candidatePlayers, unmatchedPlayers, idCrosswalk: context.crosswalk ? "available" : "unavailable",
          matchupRosters: new Set(weeklyRosters.filter((r) => r.players !== null).map((r) => r.roster_id)).size,
          completeMatchupRosters: context.rosterIds.every((id) => weeklyRosters.filter((r) => r.roster_id === id && r.players !== null && r.starters !== null).length === 1),
          completedDrafts: context.completedDrafts, missedGames: "unverified", inGameExits: "unverified", kickoffOwnership: "unverified",
        },
      });
      results.push({ week, status: "saved" as const, latestObservations: saved.latestObservations.length, refreshedAt: saved.refreshedAt, coverage: saved.coverage });
    } catch (error) {
      console.error("[injury] Weekly refresh failed", { leagueId, season, week }, error);
      results.push({ week, status: "failed" as const, reason: "Could not refresh this week. Previously saved data was not replaced." });
    }
  }
  return results;
}
