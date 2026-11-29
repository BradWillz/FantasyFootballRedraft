import { strict as assert } from "node:assert";
import { test } from "node:test";
import { calculateInjuryAnalysis, draftWeight, type InjuryAnalysisInput } from "./injury-analysis";

function fixture(): InjuryAnalysisInput {
  return {
    leagueId: "league-a",
    season: 2025,
    throughWeek: 9,
    rosterIds: [1, 2, 3],
    drafts: [{ playerId: "p1", round: 1, originalRosterId: 1 }],
    episodes: [{ id: "episode-1", playerId: "p1", week: 4, occurrenceRosterId: 1, timing: "in_game", starterAtOccurrence: true, acquiredInjuredBy: [{ rosterId: 2, week: 7 }] }],
    missedGames: [5, 6, 7, 8, 9].map((week) => ({
      playerId: "p1", gameId: `game-${week}`, week, rosterId: week < 7 ? 1 : 2, fantasyCompetitionWeek: true,
    })),
    exits: [{ playerId: "p1", gameId: "game-4", week: 4, rosterId: 1, starter: true, fantasyCompetitionWeek: true }],
    coverage: { missedGamesComplete: true, exitsComplete: true, ownershipComplete: true, draftComplete: true },
  };
}

test("trade attributes the occurrence, missed games, acquisition and draft investment separately", () => {
  const result = calculateInjuryAnalysis(fixture());
  const [a, b, c] = result.teams;
  assert.equal(a.injuryEpisodes, 1);
  assert.equal(a.gamesMissed, 2);
  assert.equal(a.draftCapitalLost, 10);
  assert.equal(a.originalDraftInvestmentLost, 10);
  assert.equal(a.starterExits, 1);
  assert.equal(b.injuryEpisodes, 0);
  assert.equal(b.gamesMissed, 3);
  assert.equal(b.draftCapitalLost, 15);
  assert.equal(b.originalDraftInvestmentLost, 0);
  assert.equal(b.acquiredInjuredPlayers, 1);
  assert.equal(c.gamesMissed, 0);
  assert.equal(c.impactScore, 0);
  assert.ok(Math.abs(a.impactScore! - (100 * (0.5 * 2 / 3 + 0.3 * 10 / 15 + 0.2))) < 1e-10);
});

test("deduplicates confirmed games and exits, including overlapping episodes", () => {
  const input = fixture();
  input.episodes.push({ ...input.episodes[0], id: "episode-2" });
  input.missedGames.push({ ...input.missedGames[0] });
  input.exits.push({ ...input.exits[0] });
  const result = calculateInjuryAnalysis(input);
  assert.equal(result.teams[0].injuryEpisodes, 2);
  assert.equal(result.teams[0].uniqueInjuredPlayers, 1);
  assert.equal(result.teams[0].gamesMissed, 2);
  assert.equal(result.teams[0].starterExits, 1);
});

test("rejects conflicting facts rather than guessing ownership", () => {
  const input = fixture();
  input.missedGames.push({ ...input.missedGames[0], rosterId: 2 });
  assert.throws(() => calculateInjuryAnalysis(input), /Conflicting injury facts/);
});

test("unknown ownership, unknown starters and incomplete coverage suppress definitive impact scores", () => {
  const input = fixture();
  input.missedGames[0].rosterId = null;
  input.exits[0].starter = null;
  const result = calculateInjuryAnalysis(input);
  assert.equal(result.unattributedMissedGames, 1);
  assert.equal(result.metricsAreLowerBounds, true);
  assert.ok(result.teams.every((team) => team.impactScore === null));
  input.coverage.missedGamesComplete = false;
  assert.equal(calculateInjuryAnalysis(input).metricsAreLowerBounds, true);
});

test("missing draft data is not treated as an undrafted player", () => {
  const input = fixture();
  input.drafts = [];
  const result = calculateInjuryAnalysis(input);
  assert.equal(result.incompleteDraftGames, 5);
  assert.equal(result.teams[0].draftCapitalLost, null);
  assert.equal(result.teams[0].impactScore, null);
});

test("undrafted and draft-round weights follow the configured model", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 8, 9, null].map(draftWeight), [5, 4, 3, 2, 2, 1.5, 1.5, 1, 0.5]);
  assert.throws(() => draftWeight(0));
});

test("weeks outside fantasy competition and weeks after the reporting cutoff are excluded", () => {
  const input = fixture();
  input.throughWeek = 7;
  input.missedGames[0].fantasyCompetitionWeek = false;
  input.exits[0].fantasyCompetitionWeek = false;
  const result = calculateInjuryAnalysis(input);
  assert.equal(result.teams[0].gamesMissed, 1);
  assert.equal(result.teams[1].gamesMissed, 1);
  assert.equal(result.teams[0].starterExits, 0);
  input.throughWeek = 6;
  assert.equal(calculateInjuryAnalysis(input).teams[1].acquiredInjuredPlayers, 0);
});

test("zero denominators produce zero scores without division errors", () => {
  const input = fixture();
  input.episodes = [];
  input.missedGames = [];
  input.exits = [];
  const result = calculateInjuryAnalysis(input);
  assert.ok(result.teams.every((team) => team.impactScore === 0));
});
