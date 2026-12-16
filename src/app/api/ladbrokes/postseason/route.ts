import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { getLadbrokesContext, getLadbrokesSession, getWeekLockDeadline } from "@/lib/ladbrokes";
import { comparePostseasonData, getPostseasonData, initializePostseason, type PostseasonBrackets, type PostseasonSeedOrders } from "@/lib/ladbrokes-postseason";
import { finalizedResults, scorePredictions, validPredictions, type RawBracketMatch } from "@/lib/ladbrokes-postseason-bracket";
import { completedRecordWeeks } from "@/lib/league-records";
import { getLeague, getLosersBracket, getNFLState, getWinnersBracket } from "@/lib/sleeper";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

async function load(season?: string) {
  const context = await getLadbrokesContext(season);
  const session = await getLadbrokesSession(context.season);
  const owner = session && context.owners.find((item) => item.rosterId === session.rosterId && item.ownerId === session.ownerId);
  let deadline: Date | null = null;
  let deadlineError: string | null = null;
  try {
    deadline = await getWeekLockDeadline(context.season, 15);
  } catch (error) {
    deadlineError = error instanceof Error ? error.message : "The NFL schedule is unavailable";
  }
  let data = await getPostseasonData(context.leagueId, context.season);
  let initializationError: string | null = null;
  if (!data && context.ended && context.season === context.seasons[0] && deadline && Date.now() < deadline.getTime()) {
    try {
      data = await initializePostseason(context.leagueId, context.season, deadline);
    } catch (error) {
      console.error("Unable to confirm postseason structure", error);
      initializationError = error instanceof Error ? error.message : "Unable to confirm postseason structure";
    }
  }
  return { context, owner, data, deadline, deadlineError, initializationError };
}

export async function GET(request: Request) {
  try {
    const season = new URL(request.url).searchParams.get("season") ?? undefined;
    const { context, owner, data, deadline, deadlineError, initializationError } = await load(season);
    const admin = await isAdmin();
    if (!data) return json({ season: context.season, seasons: context.seasons, user: owner || null, isAdmin: admin, unavailable: initializationError || deadlineError || "The confirmed postseason bracket is not available." });
    const activeOwner = owner && data.structure.teams.some((team) => team.rosterId === owner.rosterId && team.ownerId === owner.ownerId) ? owner : null;
    const ownEntry = activeOwner ? data.entries[String(activeOwner.rosterId)] ?? null : null;
    const submitted = Object.entries(data.entries).filter(([, entry]) => entry.submittedAt);
    const [league, nfl, winners, losers] = await Promise.all([
      getLeague(context.leagueId, true),
      getNFLState(true),
      getWinnersBracket(context.leagueId, true) as Promise<RawBracketMatch[]>,
      getLosersBracket(context.leagueId, true) as Promise<RawBracketMatch[]>,
    ]);
    const lastCompletedWeek = completedRecordWeeks(league, nfl);
    const actual = {
      championship: finalizedResults(data.structure.tournaments.championship, winners, lastCompletedWeek, data.structure.startWeek, "championship"),
      poop: finalizedResults(data.structure.tournaments.poop, losers, lastCompletedWeek, data.structure.startWeek, "poop"),
    };
    const revealed = ownEntry?.submittedAt ? submitted.map(([rosterId, entry]) => {
      const championship = scorePredictions(data.structure.tournaments.championship, entry.brackets.championship, actual.championship);
      const poop = scorePredictions(data.structure.tournaments.poop, entry.brackets.poop, actual.poop);
      return { rosterId: Number(rosterId), brackets: entry.brackets, submittedAt: entry.submittedAt, championship, poop };
    }) : null;
    return json({
      season: context.season, seasons: context.seasons, user: activeOwner || null, isAdmin: admin,
      structure: data.structure, ownEntry, actual, revealed,
      placements: { championship: winners.filter((match) => match.p && match.p !== 1), poop: losers.filter((match) => match.p && match.p !== 1) },
      statuses: data.structure.teams.map((team) => ({ rosterId: team.rosterId, submitted: Boolean(data.entries[String(team.rosterId)]?.submittedAt) })),
      deadline: data.deadlineOverride || deadline?.toISOString() || null,
      deadlineError, deadlineAudit: admin ? data.deadlineAudit : undefined,
      canEdit: Boolean(activeOwner && !ownEntry?.submittedAt && deadline && context.season === context.seasons[0]
        && Date.now() < new Date(data.deadlineOverride || deadline).getTime()),
    });
  } catch (error) {
    console.error("Unable to load Ladbrokes postseason", error);
    return json({ error: error instanceof Error ? error.message : "Unable to load postseason" }, 503);
  }
}

async function save(request: Request, submit: boolean) {
  let body: { season?: string; version?: string; revision?: number; brackets?: PostseasonBrackets };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid request body" }, 400);
  try {
    const { context, owner, deadline } = await load();
    if (!owner) return json({ error: "Sign in with your Ladbrokes access code" }, 401);
    if (body.season !== context.season) return json({ error: "Invalid or expired season" }, 400);
    if (!deadline) return json({ error: "The NFL schedule is unavailable; submissions are closed" }, 423);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const data = await getPostseasonData(context.leagueId, context.season);
      if (!data) return json({ error: "The postseason bracket has not been confirmed" }, 423);
      if (!data.structure.teams.some((team) => team.rosterId === owner.rosterId && team.ownerId === owner.ownerId)) return json({ error: "The signed-in owner does not match this tournament" }, 401);
      if (Date.now() >= new Date(data.deadlineOverride || deadline).getTime()) return json({ error: "The submission deadline has passed" }, 423);
      if (body.version !== data.structure.version) return json({ error: "The tournament structure has changed" }, 409);
      const existing = data.entries[String(owner.rosterId)];
      if (existing?.submittedAt) return json({ error: "Your brackets are already locked" }, 409);
      if (body.revision !== (existing?.revision ?? 0)) return json({ error: "Your draft changed elsewhere; reload before saving" }, 409);
      if (!body.brackets || !validPredictions(data.structure.tournaments.championship, body.brackets.championship, submit)
        || !validPredictions(data.structure.tournaments.poop, body.brackets.poop, submit)) return json({ error: "The bracket contains incomplete or invalid predictions" }, 400);
      const entry = { brackets: body.brackets, revision: (existing?.revision ?? 0) + 1, submittedAt: submit ? new Date().toISOString() : null };
      const next = { ...data, entries: { ...data.entries, [String(owner.rosterId)]: entry } };
      if (await comparePostseasonData(data, next)) return json({ entry });
    }
    return json({ error: "The bracket changed repeatedly; please try again" }, 409);
  } catch (error) {
    console.error("Unable to save Ladbrokes postseason", error);
    return json({ error: error instanceof Error ? error.message : "Unable to save brackets" }, 503);
  }
}

export const PUT = (request: Request) => save(request, false);
export const POST = (request: Request) => save(request, true);

export async function PATCH(request: Request) {
  if (!(await isAdmin())) return json({ error: "Unauthorized" }, 401);
  let body: { deadline?: string; confirmed?: boolean; seedOrders?: PostseasonSeedOrders; season?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const context = await getLadbrokesContext();
  if (body?.seedOrders) {
    if (!body.confirmed || body.season !== context.season || !context.ended) return json({ error: "Confirm the current postseason seeds" }, 400);
    if (await getPostseasonData(context.leagueId, context.season)) return json({ error: "The tournament structure is already locked" }, 409);
    try {
      const deadline = await getWeekLockDeadline(context.season, 15);
      await initializePostseason(context.leagueId, context.season, deadline, body.seedOrders);
      return json({ confirmed: true });
    } catch (error) {
      console.error("Unable to confirm postseason seeds", error);
      return json({ error: error instanceof Error ? error.message : "Unable to confirm seeds" }, 400);
    }
  }
  const time = typeof body?.deadline === "string" ? Date.parse(body.deadline) : NaN;
  if (!body?.confirmed || !Number.isFinite(time)) return json({ error: "Confirm a valid deadline" }, 400);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const data = await getPostseasonData(context.leagueId, context.season);
    if (!data) return json({ error: "No confirmed tournament structure" }, 409);
    const value = new Date(time).toISOString();
    const next = { ...data, deadlineOverride: value, deadlineAudit: [...data.deadlineAudit, { previous: data.deadlineOverride, deadline: value, changedAt: new Date().toISOString() }] };
    if (await comparePostseasonData(data, next)) return json({ deadline: value });
  }
  return json({ error: "Settings changed repeatedly; please retry" }, 409);
}
