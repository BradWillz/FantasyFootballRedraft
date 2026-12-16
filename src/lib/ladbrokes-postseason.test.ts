import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import headers from "next/headers";
import { RequestCookies } from "next/dist/compiled/@edge-runtime/cookies";
import { GET, PATCH, POST, PUT } from "../app/api/ladbrokes/postseason/route";
import { POST as signInRoute } from "../app/api/ladbrokes/session/route";
import { SLEEPER_LEAGUE_ID } from "./config";
import { LADBROKES_COOKIE, authenticateLadbrokesCode, provisionAccessCode } from "./ladbrokes";
import { getPostseasonData, postseasonKey } from "./ladbrokes-postseason";
import { bracketTeams, cleanPredictions, confirmedTournament, finalizedResults, predictionOutcome, scorePredictions, type RawBracketMatch } from "./ladbrokes-postseason-bracket";
import { sharedDelete } from "./shared-store";

const bracket = (offset: number): RawBracketMatch[] => [
  { m: 1, r: 1, t1: offset + 1, t2: offset + 2 },
  { m: 2, r: 1, t1: offset + 3, t2: offset + 4 },
  { m: 3, r: 2, t1: offset + 5, t2_from: { w: 1 } },
  { m: 4, r: 2, t1: offset + 6, t2_from: { w: 2 } },
  { m: 6, r: 3, p: 1, t1_from: { w: 3 }, t2_from: { w: 4 } },
  { m: 7, r: 3, p: 3, t1_from: { l: 3 }, t2_from: { l: 4 } },
];
const picks = { championship: { "1": 1, "2": 3, "3": 5, "4": 6, "6": 5 }, poop: { "1": 7, "2": 9, "3": 11, "4": 12, "6": 11 } };
let jar: RequestCookies;
let savedEnvironment: Record<string, string | undefined>;
const environmentKeys = ["NODE_ENV", "ADMIN_PASSWORD", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"] as const;
let kickoff: string;
let nflWeek: number;
let lastScored: number;
let reseed: number;
let actualWinners: RawBracketMatch[];

beforeEach(() => {
  savedEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  for (const key of environmentKeys) delete process.env[key];
  Object.assign(process.env, { NODE_ENV: "development", ADMIN_PASSWORD: "postseason-test" });
  jar = new RequestCookies(new Headers());
  kickoff = "2099-12-17";
  nflWeek = 15;
  lastScored = 14;
  reseed = 0;
  actualWinners = bracket(0);
  mock.method(headers, "cookies", async () => jar);
  mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("games.csv")) return new Response(`season,week,game_type,gameday,gametime\n2026,15,REG,${kickoff},20:15\n`);
    if (url.endsWith("/state/nfl")) return Response.json({ season: "2026", season_type: "regular", week: nflWeek, leg: nflWeek });
    if (url.endsWith("/rosters")) return Response.json(Array.from({ length: 12 }, (_, i) => ({ roster_id: i + 1, owner_id: `owner-${i + 1}` })));
    if (url.endsWith("/users")) return Response.json(Array.from({ length: 12 }, (_, i) => ({ user_id: `owner-${i + 1}`, username: `manager${i + 1}` })));
    if (url.endsWith("/winners_bracket")) return Response.json(actualWinners);
    if (url.endsWith("/losers_bracket")) return Response.json(bracket(6));
    if (/\/league\/\d+$/.test(url)) return Response.json({ league_id: SLEEPER_LEAGUE_ID, season: "2026", status: "post_season", settings: { last_scored_leg: lastScored, playoff_week_start: 15, playoff_reseed: reseed } });
    throw new Error(`Unexpected request: ${url}`);
  });
});

afterEach(async () => {
  await sharedDelete(postseasonKey(SLEEPER_LEAGUE_ID, "2026"));
  await sharedDelete("redraft:2026:ladbrokes:access");
  mock.restoreAll();
  for (const key of environmentKeys) {
    if (savedEnvironment[key] === undefined) delete process.env[key];
    else Object.assign(process.env, { [key]: savedEnvironment[key] });
  }
});

async function signIn(id: number) {
  const code = await provisionAccessCode({ rosterId: id, ownerId: `owner-${id}`, displayName: `Manager ${id}`, username: `@manager${id}` }, "2026");
  const session = await authenticateLadbrokesCode(code, "2026");
  assert.ok(session?.token);
  jar.set(LADBROKES_COOKIE, session.token);
}
const request = (method: string, body: unknown) => new Request("http://localhost/api/ladbrokes/postseason", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const get = () => GET(new Request("http://localhost/api/ladbrokes/postseason"));

test("six-team paths include confirmed byes and invalidate only dependent selections", () => {
  const structure = confirmedTournament(bracket(0));
  assert.equal(structure.matches.length, 5);
  assert.deepEqual(bracketTeams(structure.matches.find((match) => match.id === 3)!, picks.championship), [5, 1]);
  const changed = cleanPredictions(structure, { ...picks.championship, "1": 2, "3": 1, "6": 1 });
  assert.deepEqual(changed, { "1": 2, "2": 3, "4": 6 });
  assert.throws(() => confirmedTournament(bracket(0).filter((match) => match.m !== 1)));
});

test("actual losers advance only when confirmed Sleeper fixtures follow the loser path", () => {
  const structure = confirmedTournament(bracket(6));
  const raw = bracket(6).map((match) => match.m === 1 ? { ...match, w: 8, l: 7 } : match.m === 2 ? { ...match, w: 10, l: 9 } : match.m === 3 ? { ...match, t1: 11, t2: 8, w: 11, l: 8 } : match);
  const actual = finalizedResults(structure, raw, 16, 15, "poop");
  assert.deepEqual(actual, { "1": 7, "2": 9 });
  const corrected = raw.map((match) => match.m === 3 ? { ...match, t2: 7, w: 7, l: 11 } : match);
  assert.deepEqual(finalizedResults(structure, corrected, 16, 15, "poop"), { "1": 7, "2": 9, "3": 11 });
  assert.deepEqual(finalizedResults(structure, corrected, 14, 15, "poop"), {});
});

test("reseeded semi-finals pair the strongest bye with the weakest advancing seed", () => {
  const structure = { ...confirmedTournament(bracket(0)), reseedOrder: [5, 6, 1, 2, 3, 4] };
  const initial = { "1": 1, "2": 4 };
  assert.deepEqual(bracketTeams(structure.matches.find((match) => match.id === 3)!, initial, structure), [5, 4]);
  assert.deepEqual(bracketTeams(structure.matches.find((match) => match.id === 4)!, initial, structure), [6, 1]);
  assert.deepEqual(cleanPredictions(structure, { ...initial, "3": 4, "4": 1, "6": 4 }), { "1": 1, "2": 4, "3": 4, "4": 1, "6": 4 });
});

test("round scoring awards the correct champion even with a different predicted opponent", () => {
  const structure = confirmedTournament(bracket(0));
  assert.deepEqual(scorePredictions(structure, picks.championship, { "1": 1, "2": 4, "3": 5, "4": 4, "6": 5 }), { points: 7, correct: 3 });
});

test("prediction indicators follow round scoring even when reseeding moves a team", () => {
  const structure = confirmedTournament(bracket(0));
  const semi = structure.matches.find((match) => match.id === 3)!;
  assert.equal(predictionOutcome(structure, semi, 1, { "3": 5 }), "pending");
  assert.equal(predictionOutcome(structure, semi, 1, { "4": 1 }), "correct");
  assert.equal(predictionOutcome(structure, semi, 1, { "3": 5, "4": 6 }), "incorrect");
});

test("drafts are private, submissions atomic, and other entries reveal immediately after locking", async () => {
  await signIn(1);
  const initial = await (await get()).json();
  assert.equal(initial.revealed, null);
  const payload = { season: "2026", version: initial.structure.version, revision: 0, brackets: picks };
  assert.equal((await PUT(request("PUT", payload))).status, 200);
  const saved = await (await get()).json();
  assert.deepEqual(saved.ownEntry.brackets, picks);
  assert.equal(saved.revealed, null);
  const submission = { ...payload, revision: 1 };
  const responses = await Promise.all([POST(request("POST", submission)), POST(request("POST", submission))]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
  assert.equal((await (await get()).json()).revealed.length, 1);
  assert.equal((await PUT(request("PUT", { ...payload, revision: 2 }))).status, 409);
  await signIn(2);
  const other = await (await get()).json();
  assert.equal(other.revealed, null);
  assert.equal(other.ownEntry, null);
  assert.equal(other.statuses.find((item: { rosterId: number }) => item.rosterId === 1).submitted, true);
  assert.ok((await getPostseasonData(SLEEPER_LEAGUE_ID, "2026"))?.entries["1"].submittedAt);
  assert.equal((await POST(request("POST", { ...payload, rosterId: 1 }))).status, 200);
  const both = await (await get()).json();
  assert.equal(both.revealed.length, 2);
  assert.equal(both.ownEntry.brackets.championship["6"], picks.championship["6"]);
});

test("invalid paths and deadlines reject writes without changing the saved draft", async () => {
  await signIn(1);
  const initial = await (await get()).json();
  const base = { season: "2026", version: initial.structure.version, revision: 0, brackets: picks };
  const invalid = { ...base, brackets: { ...picks, championship: { ...picks.championship, "6": 9 } } };
  assert.equal((await POST(request("POST", invalid))).status, 400);
  assert.equal((await POST(request("POST", { ...base, version: "stale" }))).status, 409);
  kickoff = "2000-12-17";
  assert.equal((await POST(request("POST", base))).status, 423);
  assert.equal((await (await get()).json()).ownEntry, null);
});

test("existing access codes authenticate during postseason while anonymous writes fail", async () => {
  const code = await provisionAccessCode({ rosterId: 1, ownerId: "owner-1", displayName: "Manager 1", username: "@manager1" }, "2026");
  const initial = await (await get()).json();
  const body = { season: "2026", version: initial.structure.version, revision: 0, brackets: picks };
  assert.equal((await POST(request("POST", body))).status, 401);
  const response = await signInRoute(new Request("http://localhost/api/ladbrokes/session", { method: "POST", body: JSON.stringify({ code, season: "2026" }) }));
  assert.equal(response.status, 200);
  assert.ok(response.cookies.get(LADBROKES_COOKIE)?.value);
});

test("reseeded leagues require confirmed seeds and preserve a versioned structure", async () => {
  reseed = 1;
  const unavailable = await (await get()).json();
  assert.match(unavailable.unavailable, /Reseeding requires/);
  const seedOrders = { championship: [5, 6, 1, 2, 3, 4], poop: [11, 12, 7, 8, 9, 10] };
  assert.equal((await PATCH(request("PATCH", { season: "2026", confirmed: true, seedOrders }))).status, 200);
  const confirmed = await (await get()).json();
  assert.deepEqual(confirmed.structure.tournaments.championship.reseedOrder, seedOrders.championship);
  assert.equal((await PATCH(request("PATCH", { season: "2026", confirmed: true, seedOrders }))).status, 409);
});

test("confirmed results update scores without changing submitted predictions", async () => {
  await signIn(1);
  const initial = await (await get()).json();
  assert.equal((await POST(request("POST", { season: "2026", version: initial.structure.version, revision: 0, brackets: picks }))).status, 200);
  actualWinners = bracket(0).map((match) => match.m === 1 ? { ...match, w: 1, l: 2 } : match.m === 2 ? { ...match, w: 3, l: 4 } : match);
  nflWeek = 16;
  lastScored = 15;
  const updated = await (await get()).json();
  assert.deepEqual(updated.ownEntry.brackets, picks);
  assert.deepEqual(updated.actual.championship, { "1": 1, "2": 3 });
  assert.equal(updated.revealed[0].championship.points, 2);
});

test("commissioner deadline overrides are audited without touching submissions", async () => {
  await signIn(1);
  const initial = await (await get()).json();
  const payload = { season: "2026", version: initial.structure.version, revision: 0, brackets: picks };
  assert.equal((await PUT(request("PUT", payload))).status, 200);
  assert.equal((await PATCH(request("PATCH", { deadline: "2099-12-19T12:00:00Z", confirmed: true }))).status, 200);
  const result = await (await get()).json();
  assert.equal(result.deadlineAudit.length, 1);
  assert.equal(result.deadline, "2099-12-19T12:00:00.000Z");
  assert.deepEqual(result.ownEntry.brackets, picks);
});
