import { createHash } from "node:crypto";
import { getLeague, getLeagueRosters, getLeagueUsers, getLosersBracket, getWinnersBracket } from "./sleeper";
import { getDisplayName } from "./normalize-username";
import { sharedCompareAndSet, sharedGet } from "./shared-store";
import { confirmedTournament, type Predictions, type RawBracketMatch, type Tournament, type TournamentStructure } from "./ladbrokes-postseason-bracket";

export type PostseasonTeam = { rosterId: number; ownerId: string; manager: string; team: string; avatar: string | null };
export type PostseasonBrackets = Record<Tournament, Predictions>;
export type PostseasonSeedOrders = Record<Tournament, number[]>;
export type PostseasonStructure = {
  leagueId: string;
  season: string;
  startWeek: number;
  version: string;
  teams: PostseasonTeam[];
  tournaments: Record<Tournament, TournamentStructure>;
};
export type PostseasonEntry = { brackets: PostseasonBrackets; revision: number; submittedAt: string | null };
export type PostseasonData = {
  structure: PostseasonStructure;
  entries: Record<string, PostseasonEntry>;
  deadlineOverride: string | null;
  deadlineAudit: Array<{ previous: string | null; deadline: string; changedAt: string }>;
};

type SleeperTeam = { roster_id: number; owner_id?: string | null };
type SleeperUser = { user_id: string; username?: string; display_name?: string; avatar?: string | null; metadata?: { team_name?: string; avatar?: string } };
type League = { settings?: { last_scored_leg?: number; playoff_week_start?: number; playoff_reseed?: number } };

export const postseasonKey = (leagueId: string, season: string) => `ladbrokes:postseason:${leagueId}:${season}:v1`;
export const getPostseasonData = (leagueId: string, season: string) => sharedGet<PostseasonData>(postseasonKey(leagueId, season));
export const comparePostseasonData = (data: PostseasonData, next: PostseasonData) =>
  sharedCompareAndSet(postseasonKey(data.structure.leagueId, data.structure.season), data, next);

export async function initializePostseason(leagueId: string, season: string, deadline: Date, seedOrders?: PostseasonSeedOrders): Promise<PostseasonData> {
  const existing = await getPostseasonData(leagueId, season);
  if (existing) return existing;
  if (Date.now() >= deadline.getTime()) throw new Error("The initial bracket was not saved before the submission deadline");
  const [league, rawWinners, rawLosers, rawRosters, rawUsers] = await Promise.all([
    getLeague(leagueId, true) as Promise<League>,
    getWinnersBracket(leagueId, true) as Promise<RawBracketMatch[]>,
    getLosersBracket(leagueId, true) as Promise<RawBracketMatch[]>,
    getLeagueRosters(leagueId, true) as Promise<SleeperTeam[]>,
    getLeagueUsers(leagueId, true) as Promise<SleeperUser[]>,
  ]);
  const startWeek = Number(league.settings?.playoff_week_start ?? 15);
  if (startWeek !== 15 || (league.settings?.last_scored_leg ?? 0) < startWeek - 1) {
    throw new Error("The Week 15 tournament has not been confirmed by Sleeper");
  }
  if ([...rawWinners, ...rawLosers].some((match) => match.r === 1 && (match.w != null || match.l != null))) {
    throw new Error("The bracket has already started and cannot be captured as an initial structure");
  }
  const tournaments = { championship: confirmedTournament(rawWinners), poop: confirmedTournament(rawLosers) };
  if (league.settings?.playoff_reseed) {
    for (const type of ["championship", "poop"] as const) {
      const order = seedOrders?.[type];
      if (!Array.isArray(order) || order.length !== 6 || new Set(order).size !== 6
        || !order.every((id) => Number.isInteger(id) && tournaments[type].participants.includes(id))) {
        throw new Error("Reseeding requires the commissioner to confirm all six seeds for each tournament");
      }
      tournaments[type].reseedOrder = order;
    }
  } else if (seedOrders) {
    throw new Error("Sleeper does not have playoff reseeding enabled");
  }
  const ids = [...tournaments.championship.participants, ...tournaments.poop.participants];
  if (new Set(ids).size !== 12 || rawRosters.filter((roster) => roster.owner_id).length !== 12) {
    throw new Error("Sleeper has not confirmed twelve distinct tournament participants");
  }
  const users = new Map(rawUsers.map((user) => [user.user_id, user]));
  const teams = rawRosters.filter((roster) => ids.includes(roster.roster_id)).map((roster) => {
    if (!roster.owner_id) throw new Error("A tournament participant does not have an owner");
    const user = users.get(roster.owner_id);
    if (!user) throw new Error("A tournament participant is missing from Sleeper users");
    const manager = getDisplayName(user.username || user.display_name || user.user_id);
    return {
      rosterId: roster.roster_id, ownerId: roster.owner_id, manager,
      team: user.metadata?.team_name?.trim() || manager,
      avatar: user.metadata?.avatar || (user.avatar ? `https://sleepercdn.com/avatars/${user.avatar}` : null),
    };
  });
  const snapshot = { leagueId, season, startWeek, teams, tournaments };
  const version = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  const data: PostseasonData = { structure: { ...snapshot, version }, entries: {}, deadlineOverride: null, deadlineAudit: [] };
  if (await sharedCompareAndSet(postseasonKey(leagueId, season), null, data)) return data;
  const concurrent = await getPostseasonData(leagueId, season);
  if (!concurrent) throw new Error("Unable to save the tournament structure");
  return concurrent;
}
