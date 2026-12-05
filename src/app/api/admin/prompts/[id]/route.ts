import { NextRequest, NextResponse } from "next/server";
import { and, count, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLog, promptRevisions, prompts, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import {
  computePromptTextChange,
  patchPromptSchema,
  resolveDeletePromptAction,
} from "@/lib/promptEdit";

function decodePromptId(rawId: string): string | null {
  try {
    const decoded = decodeURIComponent(rawId).trim();
    if (!decoded || decoded.length > 80) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { id: rawId } = await context.params;
  const promptId = decodePromptId(rawId);
  if (!promptId) {
    return NextResponse.json(
      { error: "invalid_id" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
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

  const parsed = patchPromptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_input",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const existingRows = await db
    .select()
    .from(prompts)
    .where(eq(prompts.id, promptId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const countRows = await db
    .select({ value: count() })
    .from(recordings)
    .where(eq(recordings.promptId, promptId));
  const recordingsCount = Number(countRows[0]?.value ?? 0);

  const now = new Date();
  const data = parsed.data;
  const nextTextMi = data.text_mi ?? existing.textMi;
  const nextTextEs = data.text_es ?? existing.textEs;

  const textChange = computePromptTextChange(
    {
      textMi: existing.textMi,
      textEs: existing.textEs,
      textVersion: existing.textVersion ?? 1,
      previousTextMi: existing.previousTextMi ?? null,
      previousTextEs: existing.previousTextEs ?? null,
      textUpdatedAt: existing.textUpdatedAt ?? null,
    },
    { textMi: nextTextMi, textEs: nextTextEs },
    recordingsCount,
    now
  );

  // Si cambió el texto y ya hay grabaciones:
  // 1) Fijar la versión anterior en grabaciones que aún tenían prompt_text_version NULL
  // 2) Guardar la revisión histórica con texto anterior y fecha del cambio
  if (textChange.shouldRecordRevision) {
    const prevVersion = existing.textVersion ?? 1;
    await db
      .update(recordings)
      .set({ promptTextVersion: prevVersion })
      .where(
        and(
          eq(recordings.promptId, promptId),
          isNull(recordings.promptTextVersion)
        )
      );

    await db.insert(promptRevisions).values({
      promptId,
      version: prevVersion,
      previousTextMi: existing.textMi,
      previousTextEs: existing.textEs,
      newTextMi: nextTextMi,
      newTextEs: nextTextEs,
      changedBy: session.adminId,
      changedAt: now,
    });
  }

  const updateValues: Partial<typeof prompts.$inferInsert> = {
    updatedAt: now,
  };
  if (data.text_mi !== undefined) updateValues.textMi = data.text_mi;
  if (data.text_es !== undefined) updateValues.textEs = data.text_es;
  if (data.unit_id !== undefined) updateValues.unitId = data.unit_id;
  if (data.literal_gloss !== undefined) {
    updateValues.literalGloss = data.literal_gloss || null;
  }
  if (data.grammar_note !== undefined) {
    updateValues.grammarNote = data.grammar_note || null;
  }
  if (data.phonetic_hint !== undefined) {
    updateValues.phoneticHint = data.phonetic_hint || null;
  }
  if (data.conflict_group_id !== undefined) {
    updateValues.conflictGroupId = data.conflict_group_id || null;
  }
  if (data.order_index !== undefined) updateValues.orderIndex = data.order_index;
  if (data.target_takes !== undefined) {
    updateValues.targetTakes = data.target_takes;
  }
  if (data.is_active !== undefined) updateValues.isActive = data.is_active;

  if (textChange.shouldRecordRevision) {
    updateValues.textVersion = textChange.nextVersion;
    updateValues.previousTextMi = textChange.previousTextMi;
    updateValues.previousTextEs = textChange.previousTextEs;
    updateValues.textUpdatedAt = textChange.textUpdatedAt;
  }

  await db.update(prompts).set(updateValues).where(eq(prompts.id, promptId));

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "prompt_update",
    detail: {
      prompt_id: promptId,
      text_changed: textChange.textChanged,
      revision_recorded: textChange.shouldRecordRevision,
      recordings_count: recordingsCount,
      new_version: textChange.nextVersion,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      text_version_changed: textChange.shouldRecordRevision,
      recordings_preserved: recordingsCount,
      item: {
        id: existing.id,
        unit_id: data.unit_id ?? existing.unitId,
        order_index: data.order_index ?? existing.orderIndex,
        text_es: nextTextEs,
        text_mi: nextTextMi,
        literal_gloss:
          data.literal_gloss !== undefined
            ? data.literal_gloss || null
            : existing.literalGloss,
        grammar_note:
          data.grammar_note !== undefined
            ? data.grammar_note || null
            : existing.grammarNote,
        phonetic_hint:
          data.phonetic_hint !== undefined
            ? data.phonetic_hint || null
            : existing.phoneticHint,
        conflict_group_id:
          data.conflict_group_id !== undefined
            ? data.conflict_group_id || null
            : existing.conflictGroupId,
        target_takes: data.target_takes ?? existing.targetTakes,
        is_active: data.is_active ?? existing.isActive,
        text_version: textChange.nextVersion,
        previous_text_mi: textChange.previousTextMi,
        previous_text_es: textChange.previousTextEs,
        text_updated_at: textChange.textUpdatedAt
          ? textChange.textUpdatedAt.toISOString()
          : null,
        recordings_count: recordingsCount,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { id: rawId } = await context.params;
  const promptId = decodePromptId(rawId);
  if (!promptId) {
    return NextResponse.json(
      { error: "invalid_id" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const existingRows = await db
    .select({ id: prompts.id, isActive: prompts.isActive })
    .from(prompts)
    .where(eq(prompts.id, promptId))
    .limit(1);

  if (!existingRows[0]) {
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const countRows = await db
    .select({ value: count() })
    .from(recordings)
    .where(eq(recordings.promptId, promptId));
  const recordingsCount = Number(countRows[0]?.value ?? 0);

  const action = resolveDeletePromptAction(recordingsCount);

  if (action === "deactivate") {
    await db
      .update(prompts)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(prompts.id, promptId));

    await db.insert(auditLog).values({
      adminId: session.adminId,
      action: "prompt_deactivate",
      detail: {
        prompt_id: promptId,
        reason: "has_recordings",
        recordings_count: recordingsCount,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        action: "deactivated",
        recordings_count: recordingsCount,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  await db.delete(prompts).where(eq(prompts.id, promptId));

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "prompt_delete",
    detail: { prompt_id: promptId, recordings_count: 0 },
  });

  return NextResponse.json(
    {
      ok: true,
      action: "deleted",
      recordings_count: 0,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
