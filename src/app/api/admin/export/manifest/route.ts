import { NextRequest, NextResponse } from "next/server";
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  auditLog,
  contributors,
  inviteLinks,
  prompts,
  RECORDING_STATUSES,
  recordings,
  type StorageProvider,
} from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { buildCsv } from "@/lib/csv";
import { describeRecordingPromptVersion } from "@/lib/promptEdit";
import {
  mimeToExtension,
  presignGetObject,
  sanitizeFilenameSegment,
} from "@/lib/storage";
import { parseEndDateParam, UUID_REGEX } from "@/lib/validate";

const CSV_HEADERS = [
  "id",
  "client_uuid",
  "filename",
  "status",
  "prompt_id",
  "prompt_text_version",
  "prompt_current_text_version",
  "prompt_text_matches_current",
  "prompt_text_changed_at",
  "prompt_previous_text_mi",
  "prompt_previous_text_es",
  "unit_id",
  "source_type",
  "text_es",
  "text_mi",
  "literal_gloss",
  "grammar_note",
  "anon_code",
  "dialect_region",
  "invite_link_label",
  "invite_link_token",
  "raw_mi_mime",
  "raw_mi_bytes",
  "raw_mi_ms",
  "raw_mi_sha256",
  "sha256_verified",
  "storage_provider",
  "anon_engine",
  "review_notes",
  "device_info",
  "recorded_at",
  "created_at",
  "reviewed_at",
  "deleted_at",
  "url",
] as const;

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sp = req.nextUrl.searchParams;
  const format = (sp.get("format")?.trim().toLowerCase() ?? "json") as "json" | "csv";
  const statusParam = sp.get("status")?.trim() ?? "all";
  const unitId = sp.get("unit_id")?.trim();
  const contributorCode = sp.get("contributor")?.trim();
  const inviteLinkId = sp.get("invite_link_id")?.trim();
  const fromStr = sp.get("from")?.trim();
  const toStr = sp.get("to")?.trim();
  const includeDeleted = sp.get("include_deleted") === "1";
  const onlyWithAudio = sp.get("only_with_audio") !== "0";
  const metaOnly = sp.get("meta_only") === "1";

  const pageRaw = Number.parseInt(sp.get("page") ?? "1", 10);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const limitParam = sp.get("limit")?.trim() ?? "100";
  const limit =
    limitParam === "all" && (format === "csv" || metaOnly)
      ? 5000
      : Math.min(Math.max(Number.parseInt(limitParam, 10) || 100, 1), 200);
  const offset = (page - 1) * limit;

  const conditions = [];
  if (!includeDeleted) {
    conditions.push(isNull(recordings.deletedAt));
  }
  if (onlyWithAudio) {
    conditions.push(isNotNull(recordings.rawMiKey));
  }

  if (statusParam && statusParam !== "all") {
    const requested = statusParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => (RECORDING_STATUSES as readonly string[]).includes(s));
    if (requested.length === 1) {
      conditions.push(eq(recordings.status, requested[0]!));
    } else if (requested.length > 1) {
      conditions.push(inArray(recordings.status, requested));
    }
  }

  if (unitId) conditions.push(eq(prompts.unitId, unitId));
  if (contributorCode) conditions.push(eq(contributors.anonCode, contributorCode));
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

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const db = getDb();

  const statsRows = await db
    .select({
      total: count(),
      totalBytes: sql<number>`coalesce(sum(${recordings.rawMiBytes}), 0)::bigint`,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .leftJoin(prompts, eq(recordings.promptId, prompts.id))
    .where(whereClause);

  const total = Number(statsRows[0]?.total ?? 0);
  const totalBytes = Number(statsRows[0]?.totalBytes ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  if (metaOnly && format === "json") {
    return NextResponse.json(
      {
        generated_at: new Date().toISOString(),
        total,
        total_bytes: totalBytes,
        page,
        limit,
        total_pages: totalPages,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const rows = await db
    .select({
      id: recordings.id,
      client_uuid: recordings.clientUuid,
      prompt_id: recordings.promptId,
      prompt_text_version: recordings.promptTextVersion,
      unit_id: prompts.unitId,
      source_type: recordings.sourceType,
      text_es: recordings.textEs,
      text_mi: recordings.textMi,
      prompt_current_text_es: prompts.textEs,
      prompt_current_text_mi: prompts.textMi,
      prompt_current_version: prompts.textVersion,
      prompt_previous_text_mi: prompts.previousTextMi,
      prompt_previous_text_es: prompts.previousTextEs,
      prompt_text_updated_at: prompts.textUpdatedAt,
      literal_gloss: prompts.literalGloss,
      grammar_note: prompts.grammarNote,
      raw_mi_key: recordings.rawMiKey,
      raw_mi_url: recordings.rawMiUrl,
      raw_mi_mime: recordings.rawMiMime,
      raw_mi_ms: recordings.rawMiMs,
      raw_mi_bytes: recordings.rawMiBytes,
      raw_mi_sha256: recordings.rawMiSha256,
      sha256_verified: recordings.sha256Verified,
      storage_provider: recordings.storageProvider,
      status: recordings.status,
      anon_engine: recordings.anonEngine,
      review_notes: recordings.reviewNotes,
      device_info: recordings.deviceInfo,
      recorded_at: recordings.recordedAt,
      created_at: recordings.createdAt,
      reviewed_at: recordings.reviewedAt,
      deleted_at: recordings.deletedAt,
      anon_code: contributors.anonCode,
      dialect_region: contributors.dialectRegion,
      invite_link_label: inviteLinks.label,
      invite_link_token: inviteLinks.token,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .leftJoin(inviteLinks, eq(contributors.inviteLinkId, inviteLinks.id))
    .leftJoin(prompts, eq(recordings.promptId, prompts.id))
    .where(whereClause)
    .orderBy(asc(recordings.createdAt), asc(recordings.id))
    .limit(limit)
    .offset(offset);

  const items = await Promise.all(
    rows.map(async (r) => {
      const ext = mimeToExtension(r.raw_mi_mime ?? "audio/webm");
      const safePrompt = sanitizeFilenameSegment(r.prompt_id, "libre");
      const safeAnon = sanitizeFilenameSegment(r.anon_code, "VOZ");
      const filename = `${safePrompt}_${safeAnon}_${r.id.slice(0, 8)}.${ext}`;
      let url: string | null = null;
      let expiresAt: string | null = null;
      if (r.raw_mi_key) {
        const signed = await presignGetObject({
          key: r.raw_mi_key,
          provider: r.storage_provider as StorageProvider,
          blobUrl: r.raw_mi_url,
          expiresInSeconds: 1800,
        });
        url = signed.url;
        expiresAt = signed.expiresAt;
      }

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

      return {
        id: r.id,
        client_uuid: r.client_uuid,
        filename,
        status: r.status,
        prompt_id: r.prompt_id,
        ...versionMeta,
        unit_id: r.unit_id,
        source_type: r.source_type,
        text_es: r.text_es,
        text_mi: r.text_mi,
        literal_gloss: r.literal_gloss,
        grammar_note: r.grammar_note,
        anon_code: r.anon_code,
        dialect_region: r.dialect_region,
        invite_link_label: r.invite_link_label,
        invite_link_token: r.invite_link_token,
        raw_mi_mime: r.raw_mi_mime,
        raw_mi_bytes: r.raw_mi_bytes,
        raw_mi_ms: r.raw_mi_ms,
        raw_mi_sha256: r.raw_mi_sha256,
        sha256_verified: r.sha256_verified,
        storage_provider: r.storage_provider,
        anon_engine: r.anon_engine,
        review_notes: r.review_notes,
        device_info: r.device_info,
        recorded_at: r.recorded_at ? r.recorded_at.toISOString() : null,
        created_at: r.created_at.toISOString(),
        reviewed_at: r.reviewed_at ? r.reviewed_at.toISOString() : null,
        deleted_at: r.deleted_at ? r.deleted_at.toISOString() : null,
        url,
        expires_at: expiresAt,
      };
    })
  );

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "export",
    detail: {
      format,
      page,
      count: items.length,
      total,
      status: statusParam,
      unit_id: unitId ?? null,
      contributor: contributorCode ?? null,
    },
  });

  if (format === "csv") {
    const csv = buildCsv(CSV_HEADERS, items);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="voz_miskito_manifiesto.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(
    {
      generated_at: new Date().toISOString(),
      page,
      limit,
      total,
      total_pages: totalPages,
      total_bytes: totalBytes,
      has_more: page < totalPages,
      count: items.length,
      items,
    },
    {
      headers: {
        "Cache-Control": "no-store",
        ...(sp.get("download") === "1"
          ? { "Content-Disposition": 'attachment; filename="export_manifest.json"' }
          : {}),
      },
    }
  );
}
