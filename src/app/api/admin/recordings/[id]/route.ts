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

  await db.update(recordings).set(updateData).where(eq(recordings.id, id));

  if (
    existing[0].promptId &&
    (parsed.data.literal_gloss !== undefined || parsed.data.grammar_note !== undefined)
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

  if (parsed.data.status === "approved_raw" || parsed.data.status === "rejected") {
    await db.insert(auditLog).values({
      adminId: session.adminId,
      action: parsed.data.status === "approved_raw" ? "approve" : "reject",
      detail: { recording_id: id },
    });
  }

  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
