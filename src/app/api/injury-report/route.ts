import { isAdmin } from "@/lib/admin-auth";
import { SLEEPER_LEAGUE_ID } from "@/lib/config";
import { InjuryRefreshError, injuryWeekReport, readInjuryWeek } from "@/lib/injury-ingestion";

export async function GET(request: Request) {
  if (!await isAdmin()) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const leagueId = searchParams.get("leagueId") ?? SLEEPER_LEAGUE_ID;
  const season = Number(searchParams.get("season"));
  const week = Number(searchParams.get("week"));
  try {
    const snapshot = await readInjuryWeek(leagueId, season, week);
    if (!snapshot) return Response.json({ error: "No saved injury report for this week." }, { status: 404 });
    return Response.json(injuryWeekReport(snapshot), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof InjuryRefreshError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[injury] Saved report read failed", { leagueId: /^\d{15,22}$/.test(leagueId) ? leagueId : null, season, week }, error);
    return Response.json({ error: "Could not read the saved injury report." }, { status: 503 });
  }
}
