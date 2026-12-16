import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { parse } from "csv-parse/sync";
import { REDRAFT_SEASON, SLEEPER_LEAGUE_ID } from "./config";
import { getDisplayName } from "./normalize-username";
import { getLeague, getLeagueMatchups, getLeagueRosters, getLeagueUsers, getNFLState, getUserLeagues } from "./sleeper";
import { completedRecordWeeks } from "./league-records";
import { sharedCompareAndSet, sharedGet, sharedSet } from "./shared-store";

export const LADBROKES_COOKIE = "main-leagues-ladbrokes";
const accessKey = (season: string) => `redraft:${season}:ladbrokes:access`;
const defaultSeason = String(REDRAFT_SEASON);

export type LadbrokesOwner = {
  rosterId: number;
  ownerId: string;
  displayName: string;
  username: string;
};

export type LadbrokesMatchup = {
  id: number;
  team1: LadbrokesOwner;
  team2: LadbrokesOwner;
};

export type LadbrokesSubmission = {
  rosterId: number;
  picks: Record<string, number>;
  tiebreakers?: {
    highestScorerRosterId: number;
    lowestScorerRosterId: number;
  };
  mutes?: number[];
  lockedAt: string;
};

export type LadbrokesWeeklyResult = {
  week: number;
  winners: Array<{ rosterId: number; displayName: string; correct: number; tiebreakCorrect: number }>;
  standings: Array<{ rosterId: number; displayName: string; correct: number; incorrect: number; total: number; tiebreakCorrect: number }>;
};

type AccessRecord = { rosterId: number; ownerId: string; codeHash: string };
type SleeperRoster = { roster_id: number; owner_id?: string };
type SleeperUser = { user_id: string; username?: string; display_name?: string };
type SleeperMatchup = { roster_id: number; matchup_id: number | null; points?: number | null };
type ScheduleGame = { season: string; week: string; game_type: string; gameday: string; gametime: string };
type LadbrokesLeague = {
  league_id: string;
  season: string;
  status: string;
  previous_league_id?: string | null;
  settings?: { last_scored_leg?: number; leg?: number; playoff_week_start?: number };
};
type NFLState = { season: string; season_type: string; week?: number; leg?: number };

export function ladbrokesSeasonStatus(league: LadbrokesLeague, nfl: NFLState) {
  const playoffStart = Number(league.settings?.playoff_week_start);
  const finalWeek = Number.isInteger(playoffStart) && playoffStart > 1 ? Math.min(14, playoffStart - 1) : 14;
  const week = Math.max(1, Number(nfl.week) || 0, Number(nfl.leg) || 0, Number(league.settings?.leg) || 0);
  const validWeek = Number.isInteger(nfl.week) && Number(nfl.week) >= 1 && Number(nfl.week) <= 18;
  const open = validWeek && nfl.season === league.season && nfl.season_type === "regular"
    && league.status === "in_season" && week <= finalWeek;
  const lastCompletedWeek = Math.min(finalWeek, completedRecordWeeks(league, nfl));
  const ended = Number(nfl.season) > Number(league.season)
    || (nfl.season === league.season && (week > finalWeek || (nfl.season_type !== "regular" && lastCompletedWeek === finalWeek)));
  return { week, finalWeek, open, ended, lastCompletedWeek };
}

async function getLadbrokesLeagues(nfl: NFLState) {
  const anchor = await getLeague(SLEEPER_LEAGUE_ID, true) as LadbrokesLeague;
  const leagues = [anchor];
  let current = anchor;
  while (Number(current.season) < Number(nfl.season)) {
    const rosters = await getLeagueRosters(current.league_id || SLEEPER_LEAGUE_ID, true) as SleeperRoster[];
    const ids = [...new Set(rosters.flatMap((roster) => roster.owner_id ? [roster.owner_id] : []))];
    if (!ids.length) throw new Error("Cannot find the next Ladbrokes season without league owners");
    const season = String(Number(current.season) + 1);
    const lists = await Promise.all(ids.map((id) => getUserLeagues(id, season) as Promise<LadbrokesLeague[]>));
    const matches = new Map(lists.flat().filter((league) => league.previous_league_id === current.league_id).map((league) => [league.league_id, league]));
    if (matches.size > 1) throw new Error(`Multiple successor leagues found for ${current.season}`);
    const next = matches.values().next().value as LadbrokesLeague | undefined;
    if (!next) break;
    leagues.unshift(next);
    current = next;
  }
  return leagues;
}

function easternKickoffUtc(gameday: string, gametime: string) {
  const [year, month, day] = gameday.split("-").map(Number);
  const [hour, minute] = gametime.split(":").map(Number);
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(desired)).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
  const represented = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return new Date(desired + (desired - represented));
}

export async function getWeekLockDeadline(season: string, week: number) {
  const response = await fetch("https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv", { next: { revalidate: 60 * 60 * 6 } });
  if (!response.ok) throw new Error("NFL schedule is unavailable");
  const games = parse(await response.text(), { columns: true, skip_empty_lines: true }) as ScheduleGame[];
  const kickoffs = games
    .filter((game) => game.season === season && game.game_type === "REG" && Number(game.week) === week && game.gameday && game.gametime)
    .map((game) => easternKickoffUtc(game.gameday, game.gametime).getTime());
  if (kickoffs.length === 0) throw new Error(`No NFL kickoff found for ${season} Week ${week}`);
  return new Date(Math.min(...kickoffs));
}

function accessCodeHash(code: string) {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}

function sessionSecret() {
  return process.env.ADMIN_PASSWORD || null;
}

function signSession(rosterId: number, ownerId: string, codeHash: string) {
  const secret = sessionSecret();
  if (!secret) return null;
  const payload = Buffer.from(JSON.stringify({ rosterId, ownerId, codeHash })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function readSignedSession(value?: string) {
  const secret = sessionSecret();
  const [payload, signature] = value?.split(".") ?? [];
  if (!secret || !payload || !signature) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString()) as { rosterId: number; ownerId: string; codeHash: string };
  } catch {
    return null;
  }
}

async function accessRecords(season = defaultSeason) {
  return (await sharedGet<AccessRecord[]>(accessKey(season))) ?? [];
}

export async function authenticateLadbrokesCode(code: string, season = defaultSeason) {
  const codeHash = accessCodeHash(code);
  const record = (await accessRecords(season)).find((item) => item.codeHash === codeHash);
  if (!record) return null;
  return { ...record, token: signSession(record.rosterId, record.ownerId, record.codeHash) };
}

export async function getLadbrokesSession(season = defaultSeason) {
  const signed = readSignedSession((await cookies()).get(LADBROKES_COOKIE)?.value);
  if (!signed) return null;
  const active = (await accessRecords(season)).some((record) => record.rosterId === signed.rosterId && record.ownerId === signed.ownerId && record.codeHash === signed.codeHash);
  return active ? signed : null;
}

export async function provisionAccessCode(owner: LadbrokesOwner, season = defaultSeason) {
  const code = `${owner.displayName.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase()}-${randomBytes(6).toString("hex").toUpperCase()}`;
  const records = await accessRecords(season);
  const next = records.filter((record) => record.rosterId !== owner.rosterId);
  next.push({ rosterId: owner.rosterId, ownerId: owner.ownerId, codeHash: accessCodeHash(code) });
  await sharedSet(accessKey(season), next);
  return code;
}

export async function revokeAccessCode(rosterId: number, season = defaultSeason) {
  await sharedSet(accessKey(season), (await accessRecords(season)).filter((record) => record.rosterId !== rosterId));
}

export async function getProvisionedRosterIds(season = defaultSeason) {
  return (await accessRecords(season)).map((record) => record.rosterId);
}

export function submissionsKey(week: number, season = defaultSeason) {
  return `redraft:${season}:ladbrokes:week:${week}:submissions`;
}

export async function getLadbrokesSubmissions(week: number, season = defaultSeason) {
  return (await sharedGet<LadbrokesSubmission[]>(submissionsKey(week, season))) ?? [];
}

export async function saveLadbrokesSubmissions(week: number, submissions: LadbrokesSubmission[]) {
  await sharedSet(submissionsKey(week), submissions);
}

async function updateLadbrokesSubmission(week: number, rosterId: number, submission: LadbrokesSubmission | null, season: string) {
  const key = submissionsKey(week, season);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const stored = await sharedGet<LadbrokesSubmission[]>(key);
    const submissions = stored ?? [];
    const exists = submissions.some((item) => item.rosterId === rosterId);
    if (submission ? exists : !exists) return false;
    const next = submission
      ? [...submissions, submission]
      : submissions.filter((item) => item.rosterId !== rosterId);
    // Retry if another owner submits or an admin resets while this entry is changing.
    if (await sharedCompareAndSet(key, stored, next)) return true;
  }
  throw new Error("Ladbrokes picks changed repeatedly. Please try again.");
}

export async function addLadbrokesSubmission(week: number, submission: LadbrokesSubmission, season = defaultSeason) {
  return updateLadbrokesSubmission(week, submission.rosterId, submission, season);
}

export async function resetLadbrokesSubmission(week: number, rosterId: number, season = defaultSeason) {
  return updateLadbrokesSubmission(week, rosterId, null, season);
}

export const MUTE_VOTES_REQUIRED = 3;
export const MUTE_FIRST_PICK_WEEK = 6;

export type MuteTally = {
  week: number;
  weekly: Array<{ rosterId: number; votes: number }>;
  season: Array<{ rosterId: number; votes: number }>;
  voters: number;
};

// Votes cast while picking week N+1 are about week N, so they are credited to week N.
export async function getMuteTally(throughWeek: number, season = defaultSeason, finalWeek = 14): Promise<MuteTally> {
  const weeks = Array.from({ length: Math.max(0, Math.min(throughWeek, finalWeek - 1) - MUTE_FIRST_PICK_WEEK + 2) }, (_, index) => index + MUTE_FIRST_PICK_WEEK - 1);
  const perWeek = await Promise.all(weeks.map(async (week) => ({ week, submissions: await getLadbrokesSubmissions(week + 1, season) })));
  const seasonVotes = new Map<number, number>();
  const weekly = new Map<number, number>();
  let voters = 0;
  for (const { week, submissions } of perWeek) {
    for (const submission of submissions) {
      if (!submission.mutes?.length) continue;
      if (week === throughWeek) voters += 1;
      for (const rosterId of submission.mutes) {
        seasonVotes.set(rosterId, (seasonVotes.get(rosterId) ?? 0) + 1);
        if (week === throughWeek) weekly.set(rosterId, (weekly.get(rosterId) ?? 0) + 1);
      }
    }
  }
  const toList = (map: Map<number, number>) => Array.from(map, ([rosterId, votes]) => ({ rosterId, votes })).sort((a, b) => b.votes - a.votes || a.rosterId - b.rosterId);
  return { week: throughWeek, weekly: toList(weekly), season: toList(seasonVotes), voters };
}

function buildMatchups(rawMatchups: SleeperMatchup[], owners: LadbrokesOwner[]) {
  const ownersByRoster = new Map(owners.map((owner) => [owner.rosterId, owner]));
  const grouped = new Map<number, SleeperMatchup[]>();
  for (const matchup of rawMatchups) {
    if (matchup.matchup_id == null) continue;
    grouped.set(matchup.matchup_id, [...(grouped.get(matchup.matchup_id) ?? []), matchup]);
  }
  return Array.from(grouped.entries()).flatMap(([id, pair]) => {
    const team1 = ownersByRoster.get(pair[0]?.roster_id);
    const team2 = ownersByRoster.get(pair[1]?.roster_id);
    return team1 && team2 ? [{ id, team1, team2 }] : [];
  }).sort((left, right) => left.id - right.id);
}

export function scoreLadbrokesWeek(week: number, rawMatchups: SleeperMatchup[], submissions: LadbrokesSubmission[], owners: LadbrokesOwner[]): LadbrokesWeeklyResult {
  const ownersByRoster = new Map(owners.map((owner) => [owner.rosterId, owner]));
  const grouped = new Map<number, SleeperMatchup[]>();
  for (const matchup of rawMatchups) {
    if (matchup.matchup_id == null) continue;
    grouped.set(matchup.matchup_id, [...(grouped.get(matchup.matchup_id) ?? []), matchup]);
  }
  const winnersByMatchup = new Map<number, number | null>();
  for (const [matchupId, pair] of grouped) {
    const [team1, team2] = pair;
    if (!team1 || !team2 || team1.points == null || team2.points == null || team1.points === team2.points) {
      winnersByMatchup.set(matchupId, null);
    } else {
      winnersByMatchup.set(matchupId, team1.points > team2.points ? team1.roster_id : team2.roster_id);
    }
  }
  const completedScores = rawMatchups.filter((matchup) => matchup.points != null);
  const highestScore = Math.max(...completedScores.map((matchup) => matchup.points!));
  const lowestScore = Math.min(...completedScores.map((matchup) => matchup.points!));
  const highestScorers = new Set(completedScores.filter((matchup) => matchup.points === highestScore).map((matchup) => matchup.roster_id));
  const lowestScorers = new Set(completedScores.filter((matchup) => matchup.points === lowestScore).map((matchup) => matchup.roster_id));
  const standings = submissions.map((submission) => ({
    rosterId: submission.rosterId,
    displayName: ownersByRoster.get(submission.rosterId)?.displayName ?? `Team ${submission.rosterId}`,
    correct: Array.from(winnersByMatchup).filter(([matchupId, winner]) => winner != null && submission.picks[String(matchupId)] === winner).length,
    incorrect: Array.from(winnersByMatchup).filter(([matchupId, winner]) => winner != null && submission.picks[String(matchupId)] != null && submission.picks[String(matchupId)] !== winner).length,
    total: winnersByMatchup.size,
    tiebreakCorrect: week >= 3 && submission.tiebreakers
      ? Number(highestScorers.has(submission.tiebreakers.highestScorerRosterId)) + Number(lowestScorers.has(submission.tiebreakers.lowestScorerRosterId))
      : 0,
  })).sort((left, right) => right.correct - left.correct || right.tiebreakCorrect - left.tiebreakCorrect || left.displayName.localeCompare(right.displayName));
  const topScore = standings[0]?.correct;
  const topTiebreakScore = standings[0]?.tiebreakCorrect;
  return {
    week,
    standings,
    winners: topScore == null ? [] : standings
      .filter((entry) => entry.correct === topScore && entry.tiebreakCorrect === topTiebreakScore)
      .map(({ rosterId, displayName, correct, tiebreakCorrect }) => ({ rosterId, displayName, correct, tiebreakCorrect })),
  };
}

export async function getLadbrokesHistory(lastCompletedWeek: number, owners: LadbrokesOwner[], leagueId = SLEEPER_LEAGUE_ID, season = defaultSeason) {
  const weeks = Array.from({ length: lastCompletedWeek }, (_, index) => index + 1);
  const history = await Promise.all(weeks.map(async (week) => {
    const [matchups, submissions] = await Promise.all([
      getLeagueMatchups(leagueId, week, true) as Promise<SleeperMatchup[]>,
      getLadbrokesSubmissions(week, season),
    ]);
    const groups = new Map<number, SleeperMatchup[]>();
    for (const matchup of matchups) {
      if (matchup.matchup_id != null) groups.set(matchup.matchup_id, [...(groups.get(matchup.matchup_id) ?? []), matchup]);
    }
    const rosterIds = new Set(matchups.map((matchup) => matchup.roster_id));
    const settled = groups.size > 0 && owners.every((owner) => rosterIds.has(owner.rosterId)) && [...groups.values()].every((pair) =>
      pair.length === 2 && pair.every((team) => typeof team.points === "number" && Number.isFinite(team.points)));
    return { ...scoreLadbrokesWeek(week, matchups, submissions, owners), settled };
  }));
  return history.reverse();
}

export async function getLadbrokesContext(selectedSeason?: string) {
  const nfl = await getNFLState(true) as NFLState;
  const leagues = await getLadbrokesLeagues(nfl);
  const league = selectedSeason ? leagues.find((item) => item.season === selectedSeason) : leagues[0];
  if (!league) throw new Error("Ladbrokes season not found");
  const status = ladbrokesSeasonStatus(league, nfl);
  const open = league.league_id === leagues[0].league_id && status.open;
  const [rawRosters, rawUsers, rawMatchups, lockDeadline] = await Promise.all([
    getLeagueRosters(league.league_id, true),
    getLeagueUsers(league.league_id, true),
    open ? getLeagueMatchups(league.league_id, status.week, true) : [],
    open ? getWeekLockDeadline(league.season, status.week) : null,
  ]);
  const rosters = rawRosters as SleeperRoster[];
  const users = rawUsers as SleeperUser[];
  const usersById = new Map(users.map((user) => [user.user_id, user]));
  const owners = rosters.filter((roster) => roster.owner_id).map((roster) => {
    const user = usersById.get(roster.owner_id!);
    const username = user?.username || user?.display_name || user?.user_id || `Team ${roster.roster_id}`;
    return { rosterId: roster.roster_id, ownerId: roster.owner_id!, displayName: getDisplayName(username), username: `@${username.replace(/^@/, "")}` };
  });
  const matchups = buildMatchups(rawMatchups as SleeperMatchup[], owners);
  return {
    season: league.season, leagueId: league.league_id, seasons: leagues.map((item) => item.season),
    ...status, open, lockDeadline: lockDeadline?.toISOString() ?? null,
    picksLocked: !open || !lockDeadline || Date.now() >= lockDeadline.getTime(), owners, matchups,
  };
}