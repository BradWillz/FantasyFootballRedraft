import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { MUTE_FIRST_PICK_WEEK, MUTE_VOTES_REQUIRED, addLadbrokesSubmission, getLadbrokesContext, getLadbrokesHistory, getLadbrokesSession, getLadbrokesSubmissions, resetLadbrokesSubmission, type LadbrokesSubmission } from "@/lib/ladbrokes";

export const dynamic = "force-dynamic";

export async function GET(request?: Request) {
  const season = request ? new URL(request.url).searchParams.get("season") ?? undefined : undefined;
  const context = await getLadbrokesContext(season);
  const [session, admin] = await Promise.all([getLadbrokesSession(context.season), isAdmin()]);
  const [submissions, history] = await Promise.all([
    context.open ? getLadbrokesSubmissions(context.week, context.season) : [],
    getLadbrokesHistory(context.lastCompletedWeek, context.owners, context.leagueId, context.season),
  ]);
  const owner = session ? context.owners.find((item) => item.rosterId === session.rosterId && item.ownerId === session.ownerId) : null;
  const ownSubmission = owner ? submissions.find((item) => item.rosterId === owner.rosterId) : null;
  const revealedPicks = ownSubmission ? submissions.map((submission) => ({
    rosterId: submission.rosterId,
    displayName: context.owners.find((owner) => owner.rosterId === submission.rosterId)?.displayName ?? `Team ${submission.rosterId}`,
    picks: submission.picks,
    tiebreakers: submission.tiebreakers,
    mutes: submission.mutes,
  })) : null;
  return NextResponse.json({
    week: context.week,
    season: context.season,
    seasons: context.seasons,
    open: context.open,
    ended: context.ended,
    finalWeek: context.finalWeek,
    seasonSettled: context.lastCompletedWeek === context.finalWeek && history.length === context.finalWeek && history.every((week) => week.settled),
    lastCompletedWeek: context.lastCompletedWeek,
    lockDeadline: context.lockDeadline,
    picksLocked: context.picksLocked,
    matchups: context.matchups,
    owners: context.owners,
    user: owner ?? null,
    ownSubmission: ownSubmission ?? null,
    revealedPicks,
    lockStatus: context.owners.map((owner) => ({ rosterId: owner.rosterId, displayName: owner.displayName, locked: submissions.some((item) => item.rosterId === owner.rosterId) })),
    history,
    isAdmin: admin,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const context = await getLadbrokesContext();
  if (!context.open) return NextResponse.json({ error: "Ladbrokes is closed for the season" }, { status: 423 });
  const session = await getLadbrokesSession(context.season);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!context.owners.some((owner) => owner.rosterId === session.rosterId && owner.ownerId === session.ownerId)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (context.picksLocked) return NextResponse.json({ error: "Picks are locked for this week" }, { status: 423 });
  const body = await request.json() as { season?: string; week?: number; picks?: Record<string, number>; tiebreakers?: LadbrokesSubmission["tiebreakers"]; mutes?: number[] };
  if (body.season !== context.season || body.week !== context.week || !body.picks) return NextResponse.json({ error: "Invalid or expired season or week" }, { status: 400 });
  const valid = context.matchups.length > 0 && context.matchups.every((matchup) => {
    const pick = body.picks?.[String(matchup.id)];
    return pick === matchup.team1.rosterId || pick === matchup.team2.rosterId;
  }) && Object.keys(body.picks).length === context.matchups.length;
  if (!valid) return NextResponse.json({ error: "Every matchup requires one valid pick" }, { status: 400 });
  const validRosterIds = new Set(context.owners.map((owner) => owner.rosterId));
  const validTiebreakers = body.tiebreakers
    && validRosterIds.has(body.tiebreakers.highestScorerRosterId)
    && validRosterIds.has(body.tiebreakers.lowestScorerRosterId)
    && body.tiebreakers.highestScorerRosterId !== body.tiebreakers.lowestScorerRosterId;
  if (context.week >= 3 && !validTiebreakers) {
    return NextResponse.json({ error: "Choose different managers for highest and lowest scorer" }, { status: 400 });
  }
  const mutes = body.mutes ?? [];
  const validMutes = mutes.length === MUTE_VOTES_REQUIRED
    && new Set(mutes).size === MUTE_VOTES_REQUIRED
    && mutes.every((rosterId) => validRosterIds.has(rosterId) && rosterId !== session.rosterId);
  if (context.week >= MUTE_FIRST_PICK_WEEK && !validMutes) {
    return NextResponse.json({ error: `Choose ${MUTE_VOTES_REQUIRED} different managers (not yourself) as last week's top mutes` }, { status: 400 });
  }
  const submission: LadbrokesSubmission = {
    rosterId: session.rosterId,
    picks: body.picks,
    ...(context.week >= 3 && body.tiebreakers ? { tiebreakers: body.tiebreakers } : {}),
    ...(context.week >= MUTE_FIRST_PICK_WEEK ? { mutes } : {}),
    lockedAt: new Date().toISOString(),
  };
  if (!await addLadbrokesSubmission(context.week, submission, context.season)) return NextResponse.json({ error: "Picks are already locked" }, { status: 409 });
  return NextResponse.json({ locked: true, ownSubmission: submission });
}

export async function DELETE(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || !("season" in body) || !("week" in body) || !("rosterId" in body)
    || !Number.isInteger(body.week) || !Number.isInteger(body.rosterId)) {
    return NextResponse.json({ error: "A valid week and roster are required" }, { status: 400 });
  }
  const context = await getLadbrokesContext();
  if (!context.open) return NextResponse.json({ error: "Ladbrokes is closed for the season" }, { status: 423 });
  if (body.season !== context.season) return NextResponse.json({ error: "Invalid or expired season" }, { status: 400 });
  if (body.week !== context.week) return NextResponse.json({ error: "Invalid or expired week" }, { status: 400 });
  if (context.picksLocked) return NextResponse.json({ error: "Picks cannot be reset after first kickoff" }, { status: 423 });
  const owner = context.owners.find((item) => item.rosterId === body.rosterId);
  if (!owner) return NextResponse.json({ error: "Roster not found" }, { status: 404 });
  if (!await resetLadbrokesSubmission(context.week, owner.rosterId, context.season)) {
    return NextResponse.json({ error: "This owner has no locked picks to reset" }, { status: 409 });
  }
  return NextResponse.json({ reset: true, week: context.week, rosterId: owner.rosterId });
}
