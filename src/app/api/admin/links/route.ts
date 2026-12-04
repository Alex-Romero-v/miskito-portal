import { NextRequest, NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLog, contributors, inviteLinks, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { createLinkSchema, generateInviteToken, patchLinkSchema } from "@/lib/validate";

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const rows = await db
    .select({
      id: inviteLinks.id,
      token: inviteLinks.token,
      label: inviteLinks.label,
      is_active: inviteLinks.isActive,
      expires_at: inviteLinks.expiresAt,
      max_contributors: inviteLinks.maxContributors,
      max_recordings: inviteLinks.maxRecordings,
      created_at: inviteLinks.createdAt,
      contributors_count: sql<number>`count(distinct ${contributors.id})::int`,
      recordings_count: sql<number>`count(distinct ${recordings.id})::int`,
    })
    .from(inviteLinks)
    .leftJoin(contributors, eq(contributors.inviteLinkId, inviteLinks.id))
    .leftJoin(recordings, eq(recordings.contributorId, contributors.id))
    .groupBy(inviteLinks.id)
    .orderBy(desc(inviteLinks.createdAt));

  return NextResponse.json(
    { items: rows },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = createLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = generateInviteToken();
  const db = getDb();
  const inserted = await db
    .insert(inviteLinks)
    .values({
      token,
      label: parsed.data.label,
      expiresAt: parsed.data.expires_at ? new Date(parsed.data.expires_at) : null,
      maxContributors: parsed.data.max_contributors ?? null,
      maxRecordings: parsed.data.max_recordings ?? null,
    })
    .returning();

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "link_create",
    detail: { link_id: inserted[0]!.id, label: parsed.data.label },
  });

  return NextResponse.json(
    { item: inserted[0] },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = patchLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  await db
    .update(inviteLinks)
    .set({ isActive: parsed.data.is_active })
    .where(eq(inviteLinks.id, parsed.data.id));

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: parsed.data.is_active ? "link_create" : "link_revoke",
    detail: { link_id: parsed.data.id, is_active: parsed.data.is_active },
  });

  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
