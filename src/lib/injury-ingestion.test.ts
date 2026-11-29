import { strict as assert } from "node:assert";
import { test } from "node:test";
import { injuryWeekObservations, parseInjuryIdCrosswalk, parseNflInjuryReports, weeklyRosterContext } from "./injury-data";
import { injuryWeekReport, persistInjuryWeek, readInjuryWeek, refreshInjuryWeeks, type InjuryWeek } from "./injury-ingestion";
import { injuryHistory, injuryRefreshWeeks, ruledOutPlayers } from "./injury-history";

const league = "1387824841259782144";
const csv = [
  "season,game_type,team,week,gsis_id,report_primary_injury,report_status,practice_primary_injury",
  "2026,REG,NYJ,1,00-test,Knee,Out,Knee",
  "2026,REG,NYJ,1,00-test,Knee,Out,Knee",
  "2026,REG,NYJ,2,00-test,Knee,Doubtful,Knee",
  "2026,REG,NYJ,2,00-rest,Not Injury Related - Resting Player,Out,",
  "2026,REG,NYJ,2,00-practice,,,Shoulder",
  "2026,POST,NYJ,3,00-test,Knee,Out,Knee",
].join("\n");
const players = {
  "21": { gsis_id: "00-test", full_name: "Player A" },
  "22": { gsis_id: "00-rest", full_name: "Player B" },
  "23": { gsis_id: "00-practice", full_name: "Player C" },
};
const matchups = [{ roster_id: 1, players: ["21", "22", "23"], starters: ["21"] }];

function memoryStore() {
  const rows = new Map<string, InjuryWeek>();
  return {
    async get(key: string) { return rows.get(key) ?? null; },
    async compareAndSet(key: string, previous: InjuryWeek | null, next: InjuryWeek) {
      if ((rows.get(key) ?? null) !== previous) return false;
      rows.set(key, next);
      return true;
    },
  };
}

test("parses both injury archive formats without counting practices, status changes or non-injury absences as missed games", () => {
  const feed = parseNflInjuryReports(csv.replaceAll("game_type", "season_type"), 2026);
  assert.deepEqual([...feed.coveredWeeks], [1, 2]);
  assert.equal(feed.rows.get("1:00-test")?.length, 1);
  assert.equal(feed.rows.get("2:00-rest"), undefined);
  assert.equal(feed.rows.get("2:00-practice")?.[0].status, "UNKNOWN");
  assert.equal(feed.rows.get("2:00-test")?.[0].status, "DOUBTFUL");
  assert.throws(() => parseNflInjuryReports("unexpected,headers\n1,2", 2026), /headers/);
  assert.throws(() => parseNflInjuryReports(csv, 2025), /No regular-season rows/);
});

test("uses stable IDs only, detects collisions, and does not infer a player was a starter", () => {
  const feed = parseNflInjuryReports(csv, 2026);
  assert.equal(injuryWeekObservations(feed, 1, players, matchups, [], [], []).observations[0].playerId, "21");
  const collision = injuryWeekObservations(feed, 1, { ...players, "24": players["21"] }, matchups, [], [], []);
  assert.equal(collision.observations.length, 0);
  assert.equal(collision.unmatchedPlayers, 1);
  const crosswalk = parseInjuryIdCrosswalk("sleeper_id,gsis_id\n21,00-test");
  assert.equal(injuryWeekObservations(feed, 1, {}, matchups, [], [], [], crosswalk).observations[0].playerId, "21");
  const conflict = parseInjuryIdCrosswalk("sleeper_id,gsis_id\n21,00-practice");
  assert.equal(injuryWeekObservations(feed, 1, players, matchups, [], [], [], conflict).observations.length, 0);
  assert.equal(weeklyRosterContext("21", [...matchups, { ...matchups[0], roster_id: 2 }]), null);
  assert.deepEqual(weeklyRosterContext("21", [{ ...matchups[0], starters: null }]), { rosterId: 1, starter: null });
});

test("retains a traded or dropped player via transactions without guessing weekly ownership", () => {
  const transactions = [{ transaction_id: "t1", status: "complete", status_updated: 20, type: "waiver", drops: { "21": 1 } }];
  const { observations } = injuryWeekObservations(parseNflInjuryReports(csv, 2026), 1, players, [], transactions, [], []);
  assert.equal(observations[0].playerId, "21");
  assert.equal(weeklyRosterContext("21", []), null);
});

test("refresh saves real-format source fixtures, preserves historical observations and isolates league and season", async (t) => {
  let feed = csv;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    calls.push(input);
    if (input.endsWith("injuries_2026.csv")) return new Response(feed);
    if (input.endsWith("/db_playerids.csv")) return new Response("sleeper_id,gsis_id\n21,00-test");
    if (input.endsWith(`/league/${league}`)) return Response.json({ league_id: league, season: "2026" });
    if (input.endsWith("/rosters")) return Response.json([{ roster_id: 1, players: ["21"] }]);
    if (input.endsWith("/users")) return Response.json([]);
    if (input.endsWith("/drafts")) return Response.json([{ draft_id: "draft", season: "2026", status: "complete" }]);
    if (input.endsWith("/draft/draft/picks")) return Response.json([{ player_id: "21", roster_id: 1, round: 1, draft_slot: 1, pick_no: 1 }]);
    if (input.endsWith("/players/nfl")) return Response.json(players);
    if (input.endsWith("/matchups/1")) return Response.json(matchups);
    if (input.endsWith("/transactions/1")) return Response.json([]);
    throw new Error(`Unexpected URL: ${input}`);
  });
  const store = memoryStore();
  const [result, missing] = await refreshInjuryWeeks(league, 2026, [1, 3], { store });
  assert.equal(result.status, "saved");
  assert.equal(missing.status, "unavailable");
  const saved = await readInjuryWeek(league, 2026, 1, store);
  assert.ok(saved);
  assert.equal(saved.observations.length, 1);
  const [row] = injuryWeekReport(saved).rows;
  assert.equal(row.draft?.pick_no, 1);
  assert.deepEqual(row.weeklyRoster, { rosterId: 1, starter: true });
  assert.equal(row.confirmedMissedGames, null);
  assert.equal(row.confirmedInGameExit, null);
  const moved = { ...saved, week: 2, rosterIds: [1, 2], teamNames: { 1: "First Team", 2: "Second Team" },
    matchups: [{ ...matchups[0], roster_id: 2, starters: [] }] };
  const secondWeekOut = { ...saved.latestObservations[0], week: 2 };
  moved.latestObservations = [secondWeekOut];
  moved.observations = [secondWeekOut, { ...secondWeekOut, primary: "Ankle" }];
  const history = injuryHistory([moved, saved]);
  assert.deepEqual(history.byWeek.map(({ week, outs }) => [week, outs]), [[1, 1], [2, 1]]);
  assert.deepEqual(history.teams.map(({ name, outs, starterOuts, top36Outs, draftExposure }) =>
    [name, outs, starterOuts, top36Outs, draftExposure]), [["First Team", 1, 1, 1, 5], ["Second Team", 1, 0, 1, 5]]);
  assert.equal(ruledOutPlayers([row, { ...row, status: "DOUBTFUL" }]).length, 0);
  assert.equal(ruledOutPlayers([row, { ...row, primary: "Ankle" }]).length, 1);
  assert.throws(() => injuryHistory([saved, { ...moved, season: 2025 }]), /single league and season/);
  assert.equal(await readInjuryWeek("1387824841259782145", 2026, 1, store), null);
  assert.equal(await readInjuryWeek(league, 2025, 1, store), null);
  assert.equal(await readInjuryWeek(league, 2026, 3, store), null);
  assert.equal(calls.filter((url) => url.endsWith("injuries_2026.csv")).length, 1);

  const next = { ...saved, startedAt: "2099-01-02T00:00:00Z", latestObservations: [] };
  await persistInjuryWeek(store, next);
  await persistInjuryWeek(store, saved);
  const retained = await readInjuryWeek(league, 2026, 1, store);
  assert.ok(retained);
  assert.equal(retained.observations.length, 1);
  assert.equal(injuryWeekReport(retained).rows[0].inLatestFeed, false);

  await assert.rejects(persistInjuryWeek(store, {
    ...next, startedAt: "2099-01-03T00:00:00Z",
    coverage: { ...next.coverage, completeMatchupRosters: false },
  }), /incomplete matchup records/);

  feed = csv.replaceAll("2026,REG,NYJ,1", "2026,POST,NYJ,1");
  assert.equal((await refreshInjuryWeeks(league, 2026, [1], { store }))[0].status, "unavailable");
  assert.equal(await readInjuryWeek(league, 2026, 1, store), retained);
});

test("daily refresh reconciles recent weeks and backfills an older gap", () => {
  assert.deepEqual(injuryRefreshWeeks(12, []), [12, 11, 1]);
  assert.deepEqual(injuryRefreshWeeks(12, [12, 11, 1, 2]), [12, 11, 3]);
  assert.deepEqual(injuryRefreshWeeks(2, []), [2, 1]);
});
