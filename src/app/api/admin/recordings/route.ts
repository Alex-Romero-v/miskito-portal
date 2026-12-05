import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, ilike, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  auditLog,
  contributors,
  inviteLinks,
  prompts,
  RECORDING_STATUSES,
  recordings,
} from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import {
  batchPatchRecordingsSchema,
  parseEndDateParam,
  UUID_REGEX,
} from "@/lib/validate";

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sp = req.nextUrl.searchParams;
  const status = sp.get("status")?.trim();
  const unitId = sp.get("unit_id")?.trim();
  const contributorCode = sp.get("contributor")?.trim();
  const inviteLinkId = sp.get("invite_link_id")?.trim();
  const fromStr = sp.get("from")?.trim();
  const toStr = sp.get("to")?.trim();
  const includeDeleted = sp.get("include_deleted") === "1";
  const q = sp.get("q")?.trim();
  const cursor = sp.get("cursor")?.trim();
  const limitRaw = Number.parseInt(sp.get("limit") ?? "30", 10);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(limitRaw, 1), 100)
    : 30;

  const conditions = [];
  if (!includeDeleted) {
    conditions.push(isNull(recordings.deletedAt));
  }
  if (
    status &&
    status !== "all" &&
    (RECORDING_STATUSES as readonly string[]).includes(status)
  ) {
    conditions.push(eq(recordings.status, status));
  }
  if (unitId) {
    conditions.push(eq(prompts.unitId, unitId));
  }
  if (contributorCode) {
    conditions.push(eq(contributors.anonCode, contributorCode));
  }
  if (inviteLinkId && UUID_REGEX.test(inviteLinkId)) {
    conditions.push(eq(contributors.inviteLinkId, inviteLinkId));
  }
  if (fromStr) {
    const d = new Date(fromStr);
    if (!Number.isNaN(d.getTime())) conditions.push(gte(recordings.createdAt, d));
  }
  const toDate = parseEndDateParam(toStr);
  if (toDate) {
    conditions.push(lte(recordings.createdAt, toDate));
  }
  if (q) {
    const escaped = q.replace(/[%_\\]/g, "\\$&");
    const pattern = `%${escaped}%`;
    conditions.push(
      or(
        ilike(recordings.textEs, pattern),
        ilike(recordings.textMi, pattern),
        ilike(contributors.anonCode, pattern)
      )
    );
  }
  if (cursor) {
    const cursorDate = new Date(cursor);
    if (!Number.isNaN(cursorDate.getTime())) {
      conditions.push(lt(recordings.createdAt, cursorDate));
    }
  }

  const db = getDb();
  const rows = await db
    .select({
      id: recordings.id,
      client_uuid: recordings.clientUuid,
      prompt_id: recordings.promptId,
      unit_id: prompts.unitId,
      source_type: recordings.sourceType,
      text_es: recordings.textEs,
      text_mi: recordings.textMi,
      literal_gloss: prompts.literalGloss,
      grammar_note: prompts.grammarNote,
      raw_mi_key: recordings.rawMiKey,
      raw_mi_mime: recordings.rawMiMime,
      raw_mi_bytes: recordings.rawMiBytes,
      raw_mi_ms: recordings.rawMiMs,
      raw_mi_sha256: recordings.rawMiSha256,
      sha256_verified: recordings.sha256Verified,
      storage_provider: recordings.storageProvider,
      device_info: recordings.deviceInfo,
      status: recordings.status,
      anon_engine: recordings.anonEngine,
      review_notes: recordings.reviewNotes,
      reviewed_at: recordings.reviewedAt,
      deleted_at: recordings.deletedAt,
      raw_purged_at: recordings.rawPurgedAt,
      created_at: recordings.createdAt,
      anon_code: contributors.anonCode,
      invite_link_label: inviteLinks.label,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .leftJoin(inviteLinks, eq(contributors.inviteLinkId, inviteLinks.id))
    .leftJoin(prompts, eq(recordings.promptId, prompts.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(recordings.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore
    ? (items[items.length - 1]?.created_at.toISOString() ?? null)
    : null;

  return NextResponse.json(
    { items, next_cursor: nextCursor },
    { headers: { "Cache-Control": "no-store" } }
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

  const parsed = batchPatchRecordingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const updated = await db
    .update(recordings)
    .set({
      status: parsed.data.status,
      ...(parsed.data.anon_engine
        ? { anonEngine: parsed.data.anon_engine }
        : {}),
      reviewedBy: session.adminId,
      reviewedAt: new Date(),
    })
    .where(and(inArray(recordings.id, parsed.data.ids), isNull(recordings.deletedAt)))
    .returning({ id: recordings.id });

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: parsed.data.status === "rejected" ? "reject" : "approve",
    detail: {
      batch: true,
      status: parsed.data.status,
      anon_engine: parsed.data.anon_engine ?? null,
      count: updated.length,
    },
  });

  return NextResponse.json(
    { updated: updated.length },
    { headers: { "Cache-Control": "no-store" } }
  );
}
