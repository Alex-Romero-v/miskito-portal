import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { zipSync } from "fflate";
import { getDb } from "@/lib/db";
import { auditLog, contributors, prompts, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { getObjectBytes, mimeToExtension } from "@/lib/storage";

const MAX_ZIP_ITEMS = 50;

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const unitId = req.nextUrl.searchParams.get("unit_id")?.trim();
  const conditions = [
    eq(recordings.status, "approved_raw"),
    isNotNull(recordings.rawMiKey),
  ];
  if (unitId) conditions.push(eq(prompts.unitId, unitId));

  const db = getDb();
  const rows = await db
    .select({
      id: recordings.id,
      prompt_id: recordings.promptId,
      text_es: recordings.textEs,
      text_mi: recordings.textMi,
      raw_mi_key: recordings.rawMiKey,
      raw_mi_mime: recordings.rawMiMime,
      raw_mi_ms: recordings.rawMiMs,
      anon_code: contributors.anonCode,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .leftJoin(prompts, eq(recordings.promptId, prompts.id))
    .where(and(...conditions))
    .orderBy(asc(recordings.createdAt))
    .limit(MAX_ZIP_ITEMS + 1);

  if (rows.length > MAX_ZIP_ITEMS) {
    return NextResponse.json(
      { error: "too_many_items_use_manifest", limit: MAX_ZIP_ITEMS },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const files: Record<string, Uint8Array> = {};
  const metadata: unknown[] = [];

  for (const r of rows) {
    if (!r.raw_mi_key) continue;
    const ext = mimeToExtension(r.raw_mi_mime ?? "audio/webm");
    const filename = `${r.prompt_id ?? "libre"}_${r.anon_code}_${r.id.slice(0, 8)}.${ext}`;
    files[`audio/${filename}`] = await getObjectBytes(r.raw_mi_key);
    metadata.push({
      file: `audio/${filename}`,
      id: r.id,
      prompt_id: r.prompt_id,
      anon_code: r.anon_code,
      text_es: r.text_es,
      text_mi: r.text_mi,
      raw_mi_ms: r.raw_mi_ms,
    });
  }

  files["metadata.json"] = new TextEncoder().encode(
    JSON.stringify(metadata, null, 2)
  );

  const zipped = zipSync(files, { level: 0 });

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "export",
    detail: { format: "zip", count: rows.length, unit_id: unitId ?? null },
  });

  return new NextResponse(Buffer.from(zipped), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="voz_miskito_aprobados.zip"',
      "Cache-Control": "no-store",
    },
  });
}
