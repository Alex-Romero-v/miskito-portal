import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, gte, isNotNull, isNull, lte } from "drizzle-orm";
import { zipSync } from "fflate";
import { getDb } from "@/lib/db";
import {
  auditLog,
  contributors,
  prompts,
  RECORDING_STATUSES,
  recordings,
  type StorageProvider,
} from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { buildCsv } from "@/lib/csv";
import { describeRecordingPromptVersion } from "@/lib/promptEdit";
import {
  getObjectBytes,
  mimeToExtension,
  sanitizeFilenameSegment,
} from "@/lib/storage";
import { parseEndDateParam } from "@/lib/validate";

// Tope seguro para evitar timeout de 10 s en Vercel Hobby; lotes mayores usan ZIP en navegador
const MAX_SERVER_ZIP_ITEMS = 25;

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sp = req.nextUrl.searchParams;
  const statusParam = sp.get("status")?.trim() ?? "approved";
  const unitId = sp.get("unit_id")?.trim();
  const contributorCode = sp.get("contributor")?.trim();
  const fromStr = sp.get("from")?.trim();
  const toStr = sp.get("to")?.trim();

  const conditions = [isNull(recordings.deletedAt), isNotNull(recordings.rawMiKey)];
  if (
    statusParam &&
    statusParam !== "all" &&
    (RECORDING_STATUSES as readonly string[]).includes(statusParam)
  ) {
    conditions.push(eq(recordings.status, statusParam));
  }
  if (unitId) conditions.push(eq(prompts.unitId, unitId));
  if (contributorCode) conditions.push(eq(contributors.anonCode, contributorCode));
  if (fromStr) {
    const d = new Date(fromStr);
    if (!Number.isNaN(d.getTime())) conditions.push(gte(recordings.createdAt, d));
  }
  const toDate = parseEndDateParam(toStr);
  if (toDate) {
    conditions.push(lte(recordings.createdAt, toDate));
  }

  const db = getDb();
  const rows = await db
    .select({
      id: recordings.id,
      client_uuid: recordings.clientUuid,
      prompt_id: recordings.promptId,
      prompt_text_version: recordings.promptTextVersion,
      unit_id: prompts.unitId,
      text_es: recordings.textEs,
      text_mi: recordings.textMi,
      prompt_current_text_es: prompts.textEs,
      prompt_current_text_mi: prompts.textMi,
      prompt_current_version: prompts.textVersion,
      prompt_previous_text_mi: prompts.previousTextMi,
      prompt_previous_text_es: prompts.previousTextEs,
      prompt_text_updated_at: prompts.textUpdatedAt,
      raw_mi_key: recordings.rawMiKey,
      raw_mi_url: recordings.rawMiUrl,
      raw_mi_mime: recordings.rawMiMime,
      raw_mi_bytes: recordings.rawMiBytes,
      raw_mi_ms: recordings.rawMiMs,
      raw_mi_sha256: recordings.rawMiSha256,
      sha256_verified: recordings.sha256Verified,
      storage_provider: recordings.storageProvider,
      status: recordings.status,
      review_notes: recordings.reviewNotes,
      created_at: recordings.createdAt,
      anon_code: contributors.anonCode,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .leftJoin(prompts, eq(recordings.promptId, prompts.id))
    .where(and(...conditions))
    .orderBy(asc(recordings.createdAt))
    .limit(MAX_SERVER_ZIP_ITEMS + 1);

  if (rows.length > MAX_SERVER_ZIP_ITEMS) {
    return NextResponse.json(
      { error: "too_many_items_use_browser_zip", limit: MAX_SERVER_ZIP_ITEMS },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const files: Record<string, Uint8Array> = {};
  const metadata: Array<Record<string, unknown>> = [];

  for (const r of rows) {
    if (!r.raw_mi_key) continue;
    const ext = mimeToExtension(r.raw_mi_mime ?? "audio/webm");
    const safePrompt = sanitizeFilenameSegment(r.prompt_id, "libre");
    const safeAnon = sanitizeFilenameSegment(r.anon_code, "VOZ");
    const filename = `${safePrompt}_${safeAnon}_${r.id.slice(0, 8)}.${ext}`;
    files[`audio/${filename}`] = await getObjectBytes(r.raw_mi_key, {
      provider: r.storage_provider as StorageProvider,
      blobUrl: r.raw_mi_url,
    });
    const versionMeta = describeRecordingPromptVersion(
      {
        prompt_id: r.prompt_id,
        prompt_text_version: r.prompt_text_version,
        text_mi: r.text_mi,
        text_es: r.text_es,
      },
      r.prompt_id
        ? {
            text_mi: r.prompt_current_text_mi,
            text_es: r.prompt_current_text_es,
            text_version: r.prompt_current_version,
            previous_text_mi: r.prompt_previous_text_mi,
            previous_text_es: r.prompt_previous_text_es,
            text_updated_at: r.prompt_text_updated_at,
          }
        : null
    );
    metadata.push({
      file: `audio/${filename}`,
      id: r.id,
      client_uuid: r.client_uuid,
      status: r.status,
      prompt_id: r.prompt_id,
      ...versionMeta,
      unit_id: r.unit_id,
      anon_code: r.anon_code,
      text_es: r.text_es,
      text_mi: r.text_mi,
      raw_mi_mime: r.raw_mi_mime,
      raw_mi_bytes: r.raw_mi_bytes,
      raw_mi_ms: r.raw_mi_ms,
      raw_mi_sha256: r.raw_mi_sha256,
      sha256_verified: r.sha256_verified,
      review_notes: r.review_notes,
      created_at: r.created_at.toISOString(),
    });
  }

  files["metadata.json"] = new TextEncoder().encode(
    JSON.stringify(metadata, null, 2)
  );
  files["metadata.csv"] = new TextEncoder().encode(
    buildCsv(
      [
        "file",
        "id",
        "client_uuid",
        "status",
        "prompt_id",
        "prompt_text_version",
        "prompt_current_text_version",
        "prompt_text_matches_current",
        "prompt_text_changed_at",
        "prompt_previous_text_mi",
        "prompt_previous_text_es",
        "unit_id",
        "anon_code",
        "text_es",
        "text_mi",
        "raw_mi_mime",
        "raw_mi_bytes",
        "raw_mi_ms",
        "raw_mi_sha256",
        "sha256_verified",
        "review_notes",
        "created_at",
      ],
      metadata
    )
  );

  const zipped = zipSync(files, { level: 0 });

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "export",
    detail: { format: "zip_server", count: rows.length, status: statusParam },
  });

  return new NextResponse(Buffer.from(zipped), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="voz_miskito_lote.zip"',
      "Cache-Control": "no-store",
    },
  });
}
