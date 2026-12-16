import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { getLadbrokesContext, getProvisionedRosterIds, provisionAccessCode, revokeAccessCode } from "@/lib/ladbrokes";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { owners, season } = await getLadbrokesContext();
  const provisioned = await getProvisionedRosterIds(season);
  return NextResponse.json({ owners: owners.map((owner) => ({ ...owner, hasCode: provisioned.includes(owner.rosterId) })) });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { rosterId } = await request.json();
  const context = await getLadbrokesContext();
  if (!context.open) return NextResponse.json({ error: "Ladbrokes is closed for the season" }, { status: 423 });
  const owner = context.owners.find((item) => item.rosterId === rosterId);
  if (!owner) return NextResponse.json({ error: "Roster not found" }, { status: 404 });
  return NextResponse.json({ owner, code: await provisionAccessCode(owner, context.season) });
}

export async function DELETE(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { rosterId } = await request.json();
  if (!Number.isInteger(rosterId)) return NextResponse.json({ error: "Invalid roster" }, { status: 400 });
  const context = await getLadbrokesContext();
  await revokeAccessCode(rosterId, context.season);
  return NextResponse.json({ revoked: true });
}