import { timingSafeEqual } from "node:crypto";
import { isAdmin } from "@/lib/admin-auth";
import { SLEEPER_LEAGUE_ID } from "@/lib/config";
import { validInjuryWeek } from "@/lib/injury-data";
import { injuryRefreshWeeks } from "@/lib/injury-history";
import { InjuryRefreshError, listSavedInjuryWeeks, refreshInjuryWeeks } from "@/lib/injury-ingestion";
import { getLeague, getNFLState } from "@/lib/sleeper";

export const runtime = "nodejs";
export const maxDuration = 120;

function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

async function respond(operation: () => Promise<Response>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof InjuryRefreshError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[injury] Refresh failed", error);
    return Response.json({ error: "Could not refresh injury data. Check server logs for the failing source." }, { status: 502 });
  }
}

async function refresh(leagueId: string, season: number, weeks: number[], currentWeek: number | null) {
  const results = await refreshInjuryWeeks(leagueId, season, weeks, { currentWeek });
  const status = results.some((result) => result.status === "failed") ? 502
    : results.every((result) => result.status === "unavailable") ? 404 : 200;
  return Response.json({ leagueId, season, results }, { status });
}

export async function GET(request: Request) {
  if (!cronAuthorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return respond(async () => {
    const [league, state] = await Promise.all([getLeague(SLEEPER_LEAGUE_ID), getNFLState()]);
    const currentWeek = state.season_type === "regular" && validInjuryWeek(state.week) ? Number(state.week) : null;
    const lastWeek = currentWeek ?? (state.season_type === "post" ? 18 : null);
    if (league.season !== state.season || lastWeek === null) {
      return Response.json({ status: "skipped", reason: "No active NFL regular-season weeks for the configured league." });
    }
    const season = Number(league.season);
    const savedWeeks = await listSavedInjuryWeeks(SLEEPER_LEAGUE_ID, season);
    return refresh(SLEEPER_LEAGUE_ID, season, injuryRefreshWeeks(lastWeek, savedWeeks), currentWeek);
  });
}

export async function POST(request: Request) {
  if (!await isAdmin()) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Invalid origin" }, { status: 403 });
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return Response.json({ error: "Expected JSON" }, { status: 415 });
  }
  const body: { leagueId?: unknown; season?: unknown; weeks?: unknown } | null = await request.json().catch(() => null);
  if (!body || (body.leagueId !== undefined && (typeof body.leagueId !== "string" || !/^\d{15,22}$/.test(body.leagueId)))
    || typeof body.season !== "number" || !Number.isInteger(body.season) || body.season < 2009 || body.season > 2100
    || !Array.isArray(body.weeks) || body.weeks.length < 1 || body.weeks.length > 3 || !body.weeks.every(validInjuryWeek)
    || new Set(body.weeks).size !== body.weeks.length) {
    return Response.json({ error: "Choose a season and one to three distinct regular-season weeks." }, { status: 400 });
  }
  const { leagueId = SLEEPER_LEAGUE_ID, season, weeks } = body;
  return respond(async () => {
    const state = await getNFLState();
    const currentWeek = state.season === String(season) && state.season_type === "regular" && validInjuryWeek(state.week)
      ? Number(state.week) : null;
    return refresh(leagueId, season, weeks, currentWeek);
  });
}
