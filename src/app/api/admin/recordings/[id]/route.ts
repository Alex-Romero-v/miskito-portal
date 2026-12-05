import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLog, prompts, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { patchRecordingSchema } from "@/lib/validate";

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

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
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

  const parsed = patchRecordingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const existing = await db
    .select({ id: recordings.id, promptId: recordings.promptId })
    .from(recordings)
    .where(eq(recordings.id, id))
    .limit(1);

  if (!existing[0]) {
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const updateData: Partial<typeof recordings.$inferInsert> = {
    reviewedBy: session.adminId,
    reviewedAt: new Date(),
  };
  if (parsed.data.status !== undefined) updateData.status = parsed.data.status;
  if (parsed.data.text_mi !== undefined) updateData.textMi = parsed.data.text_mi;
  if (parsed.data.text_es !== undefined) updateData.textEs = parsed.data.text_es;
  if (parsed.data.review_notes !== undefined) {
    updateData.reviewNotes = parsed.data.review_notes;
  }
  if (parsed.data.anon_engine !== undefined) {
    updateData.anonEngine = parsed.data.anon_engine;
  }
  if (parsed.data.restore === true) {
    updateData.deletedAt = null;
    updateData.deletedBy = null;
  }

  await db.update(recordings).set(updateData).where(eq(recordings.id, id));

  if (
    existing[0].promptId &&
    (parsed.data.literal_gloss !== undefined ||
      parsed.data.grammar_note !== undefined)
  ) {
    const promptPatch: Partial<typeof prompts.$inferInsert> = {};
    if (parsed.data.literal_gloss !== undefined) {
      promptPatch.literalGloss = parsed.data.literal_gloss;
    }
    if (parsed.data.grammar_note !== undefined) {
      promptPatch.grammarNote = parsed.data.grammar_note;
    }
    await db
      .update(prompts)
      .set(promptPatch)
      .where(eq(prompts.id, existing[0].promptId));
  }

  if (parsed.data.restore === true) {
    await db.insert(auditLog).values({
      adminId: session.adminId,
      action: "restore",
      detail: { recording_id: id },
    });
  } else if (
    parsed.data.status === "approved" ||
    parsed.data.status === "rejected" ||
    parsed.data.status === "anonymized"
  ) {
    await db.insert(auditLog).values({
      adminId: session.adminId,
      action: parsed.data.status === "rejected" ? "reject" : "approve",
      detail: { recording_id: id, status: parsed.data.status },
    });
  }

  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * Borrado lógico (soft delete): conserva la fila y el audio hasta la purga explícita.
 */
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

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json(
      { error: "invalid_id" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const updated = await db
    .update(recordings)
    .set({
      deletedAt: new Date(),
      deletedBy: session.adminId,
    })
    .where(eq(recordings.id, id))
    .returning({ id: recordings.id });

  if (!updated[0]) {
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "soft_delete",
    detail: { recording_id: id },
  });

  return NextResponse.json(
    { ok: true, soft_deleted: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
