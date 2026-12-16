export type Tournament = "championship" | "poop";
export type BracketSlot = { team: number } | { match: number };
export type BracketMatch = { id: number; round: 1 | 2 | 3; slots: [BracketSlot, BracketSlot] };
export type TournamentStructure = { matches: BracketMatch[]; participants: number[]; reseedOrder?: number[] };
export type Predictions = Record<string, number>;
export type RawBracketMatch = {
  m: number;
  r: number;
  p?: number | null;
  t1?: number | null;
  t2?: number | null;
  t1_from?: { w?: number; l?: number } | null;
  t2_from?: { w?: number; l?: number } | null;
  w?: number | null;
  l?: number | null;
};

export function confirmedTournament(raw: RawBracketMatch[]): TournamentStructure {
  const final = raw.find((match) => match.r === 3 && match.p === 1);
  if (!final) throw new Error("Sleeper has not confirmed the tournament final");
  const selected: BracketMatch[] = [];
  const visiting = new Set<number>();
  const visit = (match: RawBracketMatch) => {
    if (visiting.has(match.m)) throw new Error("Sleeper bracket contains a cycle");
    visiting.add(match.m);
    if (![1, 2, 3].includes(match.r)) throw new Error("Unsupported tournament round");
    const resolve = (team: number | null | undefined, from: { w?: number; l?: number } | null | undefined): BracketSlot => {
      const source = from?.w ?? from?.l;
      if (source != null) {
        const preceding = raw.find((item) => item.m === source);
        if (!preceding || preceding.r !== match.r - 1) throw new Error("Sleeper bracket has an invalid dependency");
        visit(preceding);
        return { match: source };
      }
      if (!Number.isInteger(team) || !team) throw new Error("Sleeper has not confirmed every opening participant and bye");
      return { team };
    };
    const slots: [BracketSlot, BracketSlot] = [resolve(match.t1, match.t1_from), resolve(match.t2, match.t2_from)];
    if (!selected.some((item) => item.id === match.m)) selected.push({ id: match.m, round: match.r as 1 | 2 | 3, slots });
    visiting.delete(match.m);
  };
  visit(final);
  const matches = selected.sort((a, b) => a.round - b.round || a.id - b.id);
  const participants = matches.flatMap((match) => match.slots.flatMap((slot) => "team" in slot ? [slot.team] : []));
  if (matches.length !== 5 || matches.filter((match) => match.round === 1).length !== 2
    || matches.filter((match) => match.round === 2).length !== 2 || new Set(participants).size !== 6
    || participants.length !== 6
    || matches.some((match) => match.round === 1 && match.slots.some((slot) => "match" in slot))
    || matches.some((match) => match.round === 2 && match.slots.filter((slot) => "team" in slot).length !== 1)
    || matches.some((match) => match.round === 3 && match.slots.some((slot) => "team" in slot))) {
    throw new Error("Sleeper bracket is not a confirmed six-team tournament");
  }
  return { matches, participants };
}

export function bracketTeams(match: BracketMatch, picks: Predictions, structure?: TournamentStructure): [number | null, number | null] {
  if (match.round === 2 && structure?.reseedOrder) {
    const bye = match.slots.find((slot) => "team" in slot);
    const byes = structure.matches.filter((item) => item.round === 2).flatMap((item) => item.slots.flatMap((slot) => "team" in slot ? [slot.team] : []));
    const advancing = structure.matches.filter((item) => item.round === 1).map((item) => picks[String(item.id)]);
    if (!bye || !("team" in bye) || advancing.some((team) => team == null)) return match.slots.map((slot) => "team" in slot ? slot.team : null) as [number | null, number | null];
    const rank = (team: number) => structure.reseedOrder!.indexOf(team);
    byes.sort((a, b) => rank(a) - rank(b));
    advancing.sort((a, b) => rank(a) - rank(b));
    const opponent = advancing[bye.team === byes[0] ? 1 : 0];
    return match.slots.map((slot) => "team" in slot ? slot.team : opponent) as [number, number];
  }
  return match.slots.map((slot) => "team" in slot ? slot.team : picks[String(slot.match)] ?? null) as [number | null, number | null];
}

export function cleanPredictions(structure: TournamentStructure, picks: Predictions): Predictions {
  const result: Predictions = {};
  for (const match of structure.matches) {
    const teams = bracketTeams(match, result, structure);
    const pick = picks[String(match.id)];
    if (teams[0] != null && teams[1] != null && teams.includes(pick)) result[String(match.id)] = pick;
  }
  return result;
}

export function validPredictions(structure: TournamentStructure, picks: unknown, complete: boolean): picks is Predictions {
  if (!picks || typeof picks !== "object" || Array.isArray(picks)) return false;
  const candidate = picks as Predictions;
  const clean = cleanPredictions(structure, candidate);
  return Object.keys(candidate).length === Object.keys(clean).length
    && (!complete || Object.keys(clean).length === structure.matches.length);
}

export function finalizedResults(structure: TournamentStructure, raw: RawBracketMatch[], lastCompletedWeek: number, startWeek: number, tournament: Tournament): Predictions {
  const actual: Predictions = {};
  for (const match of structure.matches) {
    if (lastCompletedWeek < startWeek + match.round - 1) continue;
    const teams = bracketTeams(match, actual, structure);
    if (teams[0] == null || teams[1] == null) continue;
    const current = raw.find((item) => item.r === match.round && (match.round === 3 ? item.p === 1 : item.p == null)
      && item.t1 != null && item.t2 != null && teams.includes(item.t1) && teams.includes(item.t2));
    if (!current) continue;
    const advancing = tournament === "championship" ? current.w : current.l;
    if (advancing != null && teams.includes(advancing)) actual[String(match.id)] = advancing;
  }
  return actual;
}

export function predictionOutcome(structure: TournamentStructure, match: BracketMatch, pick: number, actual: Predictions): "correct" | "incorrect" | "pending" {
  const results = structure.matches.filter((item) => item.round === match.round).map((item) => actual[String(item.id)]);
  if (results.includes(pick)) return "correct";
  return results.every((result) => result != null) ? "incorrect" : "pending";
}

export function scorePredictions(structure: TournamentStructure, picks: Predictions, actual: Predictions) {
  let points = 0;
  let correct = 0;
  for (const round of [1, 2, 3] as const) {
    const matches = structure.matches.filter((match) => match.round === round);
    const confirmed = new Set(matches.flatMap((match) => actual[String(match.id)] == null ? [] : [actual[String(match.id)]]));
    for (const match of matches) {
      if (confirmed.has(picks[String(match.id)])) {
        points += 2 ** (round - 1);
        correct += 1;
      }
    }
  }
  return { points, correct };
}
