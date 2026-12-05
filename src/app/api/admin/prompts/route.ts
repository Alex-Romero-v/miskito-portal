import { NextRequest, NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { prompts, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { promptRowSchema } from "@/lib/validate";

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
      id: prompts.id,
      unit_id: prompts.unitId,
      order_index: prompts.orderIndex,
      text_es: prompts.textEs,
      text_mi: prompts.textMi,
      literal_gloss: prompts.literalGloss,
      grammar_note: prompts.grammarNote,
      phonetic_hint: prompts.phoneticHint,
      conflict_group_id: prompts.conflictGroupId,
      target_takes: prompts.targetTakes,
      is_active: prompts.isActive,
      text_version: prompts.textVersion,
      previous_text_mi: prompts.previousTextMi,
      previous_text_es: prompts.previousTextEs,
      text_updated_at: prompts.textUpdatedAt,
      recordings_count: sql<number>`count(${recordings.id})::int`,
    })
    .from(prompts)
    .leftJoin(recordings, eq(recordings.promptId, prompts.id))
    .groupBy(prompts.id)
    .orderBy(asc(prompts.unitId), asc(prompts.orderIndex), asc(prompts.id));

  return NextResponse.json(
    { items: rows },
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

  const parsed = promptRowSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const p = parsed.data;
  const db = getDb();
  await db
    .update(prompts)
    .set({
      unitId: p.unit_id,
      orderIndex: p.order_index,
      textEs: p.text_es,
      textMi: p.text_mi,
      literalGloss: p.literal_gloss ?? null,
      grammarNote: p.grammar_note ?? null,
      phoneticHint: p.phonetic_hint ?? null,
      conflictGroupId: p.conflict_group_id ?? null,
      targetTakes: p.target_takes,
      isActive: p.is_active,
    })
    .where(eq(prompts.id, p.id));

  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
