import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, gte, isNotNull, lte } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLog, contributors, prompts, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { presignGetObject } from "@/lib/storage";

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sp = req.nextUrl.searchParams;
  const unitId = sp.get("unit_id")?.trim();
  const fromStr = sp.get("from")?.trim();
  const toStr = sp.get("to")?.trim();

  const conditions = [
    eq(recordings.status, "approved_raw"),
    isNotNull(recordings.rawMiKey),
  ];

  if (unitId) conditions.push(eq(prompts.unitId, unitId));
  if (fromStr) {
    const d = new Date(fromStr);
    if (!Number.isNaN(d.getTime())) conditions.push(gte(recordings.createdAt, d));
  }
  if (toStr) {
    const d = new Date(toStr);
    if (!Number.isNaN(d.getTime())) conditions.push(lte(recordings.createdAt, d));
  }

  const db = getDb();
  const rows = await db
    .select({
      id: recordings.id,
      prompt_id: recordings.promptId,
      text_es: recordings.textEs,
      text_mi: recordings.textMi,
      literal_gloss: prompts.literalGloss,
      grammar_note: prompts.grammarNote,
      raw_mi_key: recordings.rawMiKey,
      raw_mi_mime: recordings.rawMiMime,
      raw_mi_ms: recordings.rawMiMs,
      raw_mi_bytes: recordings.rawMiBytes,
      anon_code: contributors.anonCode,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .leftJoin(prompts, eq(recordings.promptId, prompts.id))
    .where(and(...conditions))
    .orderBy(asc(recordings.createdAt));

  const items = await Promise.all(
    rows.map(async (r) => {
      const signed = await presignGetObject({
        key: r.raw_mi_key!,
        expiresInSeconds: 1800,
      });
      return {
        id: r.id,
        prompt_id: r.prompt_id,
        text_es: r.text_es,
        text_mi: r.text_mi,
        literal_gloss: r.literal_gloss,
        grammar_note: r.grammar_note,
        raw_mi_mime: r.raw_mi_mime,
        raw_mi_ms: r.raw_mi_ms,
        anon_code: r.anon_code,
        url: signed.url,
        expires_at: signed.expiresAt,
      };
    })
  );

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "export",
    detail: { format: "manifest", count: items.length, unit_id: unitId ?? null },
  });

  return NextResponse.json(
    {
      generated_at: new Date().toISOString(),
      count: items.length,
      items,
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": 'attachment; filename="export_manifest.json"',
      },
    }
  );
}
