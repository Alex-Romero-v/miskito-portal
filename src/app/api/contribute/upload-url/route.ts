import { NextRequest, NextResponse } from "next/server";
import { and, count, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contributors, inviteLinks, prompts, recordings } from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import { checkRateLimit, extractClientIp } from "@/lib/rateLimit";
import {
  buildRawKey,
  getActiveStorageProvider,
  presignPutObject,
} from "@/lib/storage";
import { normalizeAudioMime, uploadUrlSchema } from "@/lib/validate";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = uploadUrlSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const normalizedMime = normalizeAudioMime(parsed.data.mime);
  if (!normalizedMime) {
    return NextResponse.json(
      { error: "unsupported_mime" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = extractClientIp(req.headers);
  const rl = await checkRateLimit({
    scope: "upload_url",
    identifier: `${parsed.data.token}:${ip}`,
    limit: 30,
    windowMs: 10 * 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.retryAfterSec),
        },
      }
    );
  }

  const db = getDb();
  const linkRows = await db
    .select()
    .from(inviteLinks)
    .where(eq(inviteLinks.token, parsed.data.token))
    .limit(1);

  const link = linkRows[0];
  if (
    !link ||
    !constantTimeEqual(link.token, parsed.data.token) ||
    !link.isActive ||
    (link.expiresAt && link.expiresAt.getTime() <= Date.now())
  ) {
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const contribRows = await db
    .select({ id: contributors.id })
    .from(contributors)
    .where(
      and(
        eq(contributors.id, parsed.data.contributor_id),
        eq(contributors.inviteLinkId, link.id),
        eq(contributors.consentGiven, true)
      )
    )
    .limit(1);

  if (!contribRows[0]) {
    return NextResponse.json(
      { error: "invalid_contributor" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Idempotencia: si client_uuid ya fue verificado/aprobado, evitar re-subida
  const existing = await db
    .select({
      id: recordings.id,
      contributorId: recordings.contributorId,
      status: recordings.status,
      rawMiKey: recordings.rawMiKey,
    })
    .from(recordings)
    .where(eq(recordings.clientUuid, parsed.data.client_uuid))
    .limit(1);

  const existingRow = existing[0];
  if (existingRow && existingRow.contributorId !== parsed.data.contributor_id) {
    return NextResponse.json(
      { error: "client_uuid_conflict" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (
    existingRow &&
    ["verified", "approved", "anonymized", "rejected"].includes(
      existingRow.status
    )
  ) {
    return NextResponse.json(
      {
        already_confirmed: true,
        id: existingRow.id,
        status: existingRow.status,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!existingRow && link.maxRecordings !== null) {
    const recCountRows = await db
      .select({ value: count() })
      .from(recordings)
      .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
      .where(
        and(
          eq(contributors.inviteLinkId, link.id),
          isNull(recordings.deletedAt)
        )
      );
    const recCount = recCountRows[0]?.value ?? 0;
    if (Number(recCount) >= link.maxRecordings) {
      return NextResponse.json(
        { error: "link_quota_reached" },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const provider = getActiveStorageProvider();
  const key =
    existingRow?.rawMiKey ?? buildRawKey(parsed.data.client_uuid, normalizedMime);

  // Registrar estado explícito 'uploading' de forma idempotente si hay metadatos de frase
  if (!existingRow && parsed.data.text_es && parsed.data.text_mi) {
    const effectivePromptId =
      parsed.data.source_type === "guided"
        ? (parsed.data.prompt_id ?? null)
        : null;

    let promptTextVersion: number | null = null;
    if (effectivePromptId) {
      const pRows = await db
        .select({ textVersion: prompts.textVersion })
        .from(prompts)
        .where(eq(prompts.id, effectivePromptId))
        .limit(1);
      promptTextVersion = pRows[0]?.textVersion ?? 1;
    }

    await db
      .insert(recordings)
      .values({
        promptId: effectivePromptId,
        promptTextVersion,
        contributorId: parsed.data.contributor_id,
        sourceType: parsed.data.source_type ?? "guided",
        textEs: parsed.data.text_es,
        textMi: parsed.data.text_mi,
        rawMiKey: key,
        rawMiMime: normalizedMime,
        rawMiBytes: parsed.data.bytes,
        rawMiMs: parsed.data.ms,
        rawMiSha256: parsed.data.sha256 ?? null,
        storageProvider: provider,
        deviceInfo: parsed.data.device_info ?? null,
        recordedAt: parsed.data.recorded_at
          ? new Date(parsed.data.recorded_at)
          : null,
        status: "uploading",
        clientUuid: parsed.data.client_uuid,
      })
      .onConflictDoNothing({ target: recordings.clientUuid });
  }

  const { url, expiresAt } = await presignPutObject({
    key,
    contentType: normalizedMime,
    contentLength: parsed.data.bytes,
    clientUuid: parsed.data.client_uuid,
    expiresInSeconds: 300,
  });

  return NextResponse.json(
    {
      already_confirmed: false,
      upload_url: url,
      key,
      expires_at: expiresAt,
      content_type: normalizedMime,
      provider,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
