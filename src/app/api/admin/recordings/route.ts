import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, ilike, inArray, lt, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLog, contributors, prompts, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { batchPatchRecordingsSchema } from "@/lib/validate";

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
  const q = sp.get("q")?.trim();
  const cursor = sp.get("cursor")?.trim();
  const limitRaw = Number.parseInt(sp.get("limit") ?? "30", 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 30;

  const conditions = [];
  if (status && ["pending", "approved_raw", "anonymized", "rejected"].includes(status)) {
    conditions.push(eq(recordings.status, status));
  }
  if (unitId) {
    conditions.push(eq(prompts.unitId, unitId));
  }
  if (contributorCode) {
    conditions.push(eq(contributors.anonCode, contributorCode));
  }
  if (q) {
    const pattern = `%${q}%`;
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
      status: recordings.status,
      anon_engine: recordings.anonEngine,
      review_notes: recordings.reviewNotes,
      reviewed_at: recordings.reviewedAt,
      raw_purged_at: recordings.rawPurgedAt,
      created_at: recordings.createdAt,
      anon_code: contributors.anonCode,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .leftJoin(prompts, eq(recordings.promptId, prompts.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(recordings.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore
    ? items[items.length - 1]?.created_at.toISOString() ?? null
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
      ...(parsed.data.anon_engine ? { anonEngine: parsed.data.anon_engine } : {}),
      reviewedBy: session.adminId,
      reviewedAt: new Date(),
    })
    .where(inArray(recordings.id, parsed.data.ids))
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
