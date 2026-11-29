/**
 * Deterministic calculations over independently verified injury facts.
 *
 * This module does not infer injuries, missed games, ownership, or participation
 * from an injury designation. Callers must supply the corresponding evidence.
 */

export const INJURY_WEIGHTS = {
  firstRound: 5,
  secondRound: 4,
  thirdRound: 3,
  roundsFourToFive: 2,
  roundsSixToEight: 1.5,
  laterRounds: 1,
  undrafted: 0.5,
  impact: { missedGames: 0.5, draftCapital: 0.3, starterExits: 0.2 },
} as const;

export type InjuryDraft = {
  playerId: string;
  round: number | null;
  originalRosterId: number | null;
};

export type InjuryEpisode = {
  id: string;
  playerId: string;
  week: number | null;
  occurrenceRosterId: number | null;
  timing: "in_game" | "pre_game" | "practice" | "preseason" | "unknown";
  starterAtOccurrence: boolean | null;
  acquiredInjuredBy: { rosterId: number; week: number }[];
};

export type ConfirmedMissedGame = {
  playerId: string;
  gameId: string;
  week: number;
  rosterId: number | null;
  fantasyCompetitionWeek: boolean;
};

export type ConfirmedInGameExit = {
  playerId: string;
  gameId: string;
  week: number;
  rosterId: number | null;
  starter: boolean | null;
  fantasyCompetitionWeek: boolean;
};

export type InjuryAnalysisInput = {
  leagueId: string;
  season: number;
  throughWeek: number;
  rosterIds: number[];
  drafts: InjuryDraft[];
  episodes: InjuryEpisode[];
  missedGames: ConfirmedMissedGame[];
  exits: ConfirmedInGameExit[];
  coverage: {
    missedGamesComplete: boolean;
    exitsComplete: boolean;
    ownershipComplete: boolean;
    draftComplete: boolean;
  };
};

export type InjuryTeamMetrics = {
  rosterId: number;
  uniqueInjuredPlayers: number;
  injuryEpisodes: number;
  gamesMissed: number;
  inGameExits: number;
  starterExits: number;
  acquiredInjuredPlayers: number;
  injuriesToOriginallyDraftedPlayers: number;
  firstRoundGamesMissed: number;
  draftCapitalLost: number | null;
  originalDraftInvestmentLost: number | null;
  impactScore: number | null;
};

export type InjuryAnalysis = {
  leagueId: string;
  season: number;
  throughWeek: number;
  teams: InjuryTeamMetrics[];
  unattributedMissedGames: number;
  unattributedExits: number;
  incompleteDraftGames: number;
  metricsAreLowerBounds: boolean;
};

export function draftWeight(round: number | null): number {
  if (round === null) return INJURY_WEIGHTS.undrafted;
  if (!Number.isInteger(round) || round < 1) throw new Error("Draft round must be a positive integer or null for undrafted players.");
  if (round === 1) return INJURY_WEIGHTS.firstRound;
  if (round === 2) return INJURY_WEIGHTS.secondRound;
  if (round === 3) return INJURY_WEIGHTS.thirdRound;
  if (round <= 5) return INJURY_WEIGHTS.roundsFourToFive;
  if (round <= 8) return INJURY_WEIGHTS.roundsSixToEight;
  return INJURY_WEIGHTS.laterRounds;
}

function uniqueFacts<T>(items: T[], key: (item: T) => string): T[] {
  const found = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    const previous = found.get(id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(item)) {
      throw new Error(`Conflicting injury facts for ${id}.`);
    }
    found.set(id, item);
  }
  return [...found.values()];
}

export function calculateInjuryAnalysis(input: InjuryAnalysisInput): InjuryAnalysis {
  if (!input.leagueId || !Number.isInteger(input.season) || input.season < 1900
    || !Number.isInteger(input.throughWeek) || input.throughWeek < 1 || input.throughWeek > 18) {
    throw new Error("A league, season, and valid reporting week are required.");
  }
  if (new Set(input.rosterIds).size !== input.rosterIds.length
    || input.rosterIds.some((id) => !Number.isInteger(id) || id < 1)) {
    throw new Error("Roster IDs must be unique positive integers.");
  }
  const drafts = new Map(uniqueFacts(input.drafts, (draft) => draft.playerId).map((draft) => {
    draftWeight(draft.round);
    return [draft.playerId, draft] as const;
  }));
  const episodes = uniqueFacts(input.episodes, (episode) => episode.id);
  const missed = uniqueFacts(input.missedGames, (game) => `${game.playerId}:${game.gameId}`);
  const exits = uniqueFacts(input.exits, (exit) => `${exit.playerId}:${exit.gameId}`);
  const validWeek = (week: number) => Number.isInteger(week) && week >= 1 && week <= 18;
  if (input.drafts.some((draft) => !draft.playerId)
    || episodes.some((episode) => !episode.id || !episode.playerId || (episode.week !== null && !validWeek(episode.week))
      || episode.acquiredInjuredBy.some((acquisition) => !validWeek(acquisition.week)))
    || missed.some((game) => !game.playerId || !game.gameId || !validWeek(game.week))
    || exits.some((exit) => !exit.playerId || !exit.gameId || !validWeek(exit.week))) {
    throw new Error("Injury facts require valid player IDs, game IDs and weeks.");
  }
  const teams = input.rosterIds.map((rosterId) => {
    const ownedEpisodes = episodes.filter((episode) => episode.occurrenceRosterId === rosterId && episode.week !== null && episode.week <= input.throughWeek);
    const ownedGames = missed.filter((game) => game.rosterId === rosterId && game.week <= input.throughWeek && game.fantasyCompetitionWeek);
    const ownedExits = exits.filter((exit) => exit.rosterId === rosterId && exit.week <= input.throughWeek && exit.fantasyCompetitionWeek);
    const draftComplete = ownedGames.every((game) => drafts.has(game.playerId));
    const capital = draftComplete
      ? ownedGames.reduce((sum, game) => sum + draftWeight(drafts.get(game.playerId)!.round), 0)
      : null;
    const originalDraftComplete = draftComplete && ownedGames.every((game) => {
      const draft = drafts.get(game.playerId)!;
      return draft.round === null || draft.originalRosterId !== null;
    });
    const originalCapital = originalDraftComplete
      ? ownedGames.reduce((sum, game) => {
        const draft = drafts.get(game.playerId)!;
        return sum + (draft.originalRosterId === rosterId ? draftWeight(draft.round) : 0);
      }, 0)
      : null;
    return {
      rosterId,
      uniqueInjuredPlayers: new Set(ownedEpisodes.map((episode) => episode.playerId)).size,
      injuryEpisodes: ownedEpisodes.length,
      gamesMissed: ownedGames.length,
      inGameExits: ownedExits.length,
      starterExits: ownedExits.filter((exit) => exit.starter === true).length,
      acquiredInjuredPlayers: new Set(episodes.filter((episode) => episode.acquiredInjuredBy.some((acquisition) => acquisition.rosterId === rosterId && acquisition.week <= input.throughWeek)).map((episode) => episode.playerId)).size,
      injuriesToOriginallyDraftedPlayers: ownedEpisodes.filter((episode) => drafts.get(episode.playerId)?.originalRosterId === rosterId).length,
      firstRoundGamesMissed: ownedGames.filter((game) => drafts.get(game.playerId)?.round === 1).length,
      draftCapitalLost: capital,
      originalDraftInvestmentLost: originalCapital,
      impactScore: null as number | null,
    };
  });
  const completeDraftCapital = teams.every((team) => team.draftCapitalLost !== null);
  const rosterIds = new Set(input.rosterIds);
  const unattributedMissedGames = missed.filter((game) => game.week <= input.throughWeek && game.fantasyCompetitionWeek && (game.rosterId === null || !rosterIds.has(game.rosterId))).length;
  const unattributedExits = exits.filter((exit) => exit.week <= input.throughWeek && exit.fantasyCompetitionWeek && (exit.rosterId === null || !rosterIds.has(exit.rosterId))).length;
  const unknownStarters = exits.some((exit) => exit.week <= input.throughWeek && exit.fantasyCompetitionWeek && exit.starter === null);
  const unknownOccurrences = episodes.some((episode) => episode.week === null || (episode.week <= input.throughWeek && (episode.occurrenceRosterId === null || !rosterIds.has(episode.occurrenceRosterId))));
  const metricsAreLowerBounds = !input.coverage.missedGamesComplete || !input.coverage.exitsComplete
    || !input.coverage.ownershipComplete || !input.coverage.draftComplete
    || unattributedMissedGames > 0 || unattributedExits > 0 || unknownStarters || unknownOccurrences || !completeDraftCapital;
  if (!metricsAreLowerBounds) {
    const maxGames = Math.max(0, ...teams.map((team) => team.gamesMissed));
    const maxCapital = Math.max(0, ...teams.map((team) => team.draftCapitalLost ?? 0));
    const maxExits = Math.max(0, ...teams.map((team) => team.starterExits));
    for (const team of teams) {
      team.impactScore = 100 * (
        INJURY_WEIGHTS.impact.missedGames * (maxGames ? team.gamesMissed / maxGames : 0)
        + INJURY_WEIGHTS.impact.draftCapital * (maxCapital ? team.draftCapitalLost! / maxCapital : 0)
        + INJURY_WEIGHTS.impact.starterExits * (maxExits ? team.starterExits / maxExits : 0)
      );
    }
  }
  return {
    leagueId: input.leagueId,
    season: input.season,
    throughWeek: input.throughWeek,
    teams,
    unattributedMissedGames,
    unattributedExits,
    incompleteDraftGames: missed.filter((game) => game.week <= input.throughWeek && game.fantasyCompetitionWeek && rosterIds.has(game.rosterId ?? 0) && !drafts.has(game.playerId)).length,
    metricsAreLowerBounds,
  };
}
