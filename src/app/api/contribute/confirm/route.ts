import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  contributors,
  inviteLinks,
  prompts,
  recordings,
  type StorageProvider,
} from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import { checkRateLimit, extractClientIp } from "@/lib/rateLimit";
import {
  getActiveStorageProvider,
  getObjectBytes,
  headObject,
  isTrustedVercelBlobUrl,
} from "@/lib/storage";
import {
  confirmRecordingSchema,
  MAX_AUDIO_BYTES,
  normalizeAudioMime,
} from "@/lib/validate";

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

  const parsed = confirmRecordingSchema.safeParse(body);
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

  // Asegurar que raw_mi_key corresponda al client_uuid del envío
  const keyBaseName = parsed.data.raw_mi_key.split("/").pop() ?? "";
  if (
    !keyBaseName
      .toLowerCase()
      .startsWith(`${parsed.data.client_uuid.toLowerCase()}.`)
  ) {
    return NextResponse.json(
      { error: "invalid_key" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = extractClientIp(req.headers);
  const rl = await checkRateLimit({
    scope: "confirm",
    identifier: `${parsed.data.token}:${ip}`,
    limit: 40,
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

  // Idempotencia por client_uuid con verificación de propiedad
  const existingRows = await db
    .select({
      id: recordings.id,
      contributorId: recordings.contributorId,
      status: recordings.status,
      rawMiKey: recordings.rawMiKey,
      rawMiUrl: recordings.rawMiUrl,
      storageProvider: recordings.storageProvider,
      sha256Verified: recordings.sha256Verified,
    })
    .from(recordings)
    .where(eq(recordings.clientUuid, parsed.data.client_uuid))
    .limit(1);

  const existing = existingRows[0];
  if (existing && existing.contributorId !== parsed.data.contributor_id) {
    return NextResponse.json(
      { error: "client_uuid_conflict" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (
    existing &&
    ["verified", "approved", "anonymized", "rejected"].includes(existing.status)
  ) {
    return NextResponse.json(
      {
        id: existing.id,
        duplicate: true,
        status: existing.status,
        sha256_verified: existing.sha256Verified,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (existing?.rawMiKey && existing.rawMiKey !== parsed.data.raw_mi_key) {
    return NextResponse.json(
      { error: "invalid_key" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const provider: StorageProvider =
    (existing?.storageProvider as StorageProvider | undefined) ??
    getActiveStorageProvider();

  // Priorizar siempre la URL registrada por el servidor en upload-blob;
  // si viene del cliente, exigir dominio oficial HTTPS de Vercel Blob (anti-SSRF).
  const candidateBlobUrl = existing?.rawMiUrl ?? parsed.data.raw_mi_url ?? null;
  if (
    provider === "vercel_blob" &&
    candidateBlobUrl &&
    !isTrustedVercelBlobUrl(candidateBlobUrl)
  ) {
    return NextResponse.json(
      { error: "invalid_blob_url" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
  const resolvedBlobUrl =
    provider === "vercel_blob" ? candidateBlobUrl : null;

  // Asegurar registro en estado 'received' antes de verificar integridad
  let recordingId = existing?.id;
  if (!recordingId) {
    const effectivePromptId =
      parsed.data.source_type === "guided" ? parsed.data.prompt_id : null;
    let promptTextVersion: number | null = null;
    if (effectivePromptId) {
      const pRows = await db
        .select({ textVersion: prompts.textVersion })
        .from(prompts)
        .where(eq(prompts.id, effectivePromptId))
        .limit(1);
      promptTextVersion = pRows[0]?.textVersion ?? 1;
    }

    const inserted = await db
      .insert(recordings)
      .values({
        promptId: effectivePromptId,
        promptTextVersion,
        contributorId: parsed.data.contributor_id,
        sourceType: parsed.data.source_type,
        textEs: parsed.data.text_es,
        textMi: parsed.data.text_mi,
        rawMiKey: parsed.data.raw_mi_key,
        rawMiUrl: resolvedBlobUrl,
        rawMiMime: normalizedMime,
        rawMiBytes: parsed.data.bytes,
        rawMiMs: parsed.data.ms,
        rawMiSha256: parsed.data.sha256,
        sha256Verified: false,
        storageProvider: provider,
        deviceInfo: parsed.data.device_info ?? null,
        recordedAt: parsed.data.recorded_at
          ? new Date(parsed.data.recorded_at)
          : null,
        status: "received",
        clientUuid: parsed.data.client_uuid,
      })
      .onConflictDoUpdate({
        target: recordings.clientUuid,
        set: {
          rawMiKey: parsed.data.raw_mi_key,
          rawMiUrl: resolvedBlobUrl,
          rawMiMime: normalizedMime,
          rawMiBytes: parsed.data.bytes,
          rawMiMs: parsed.data.ms,
          rawMiSha256: parsed.data.sha256,
          storageProvider: provider,
          status: "received",
        },
      })
      .returning({ id: recordings.id });
    recordingId = inserted[0]!.id;
  } else {
    await db
      .update(recordings)
      .set({
        rawMiKey: parsed.data.raw_mi_key,
        rawMiUrl: resolvedBlobUrl,
        rawMiMime: normalizedMime,
        rawMiBytes: parsed.data.bytes,
        rawMiMs: parsed.data.ms,
        rawMiSha256: parsed.data.sha256,
        deviceInfo: parsed.data.device_info ?? null,
        status: "received",
      })
      .where(eq(recordings.id, recordingId));
  }

  // 1. Verificar existencia y tamaño exacto en almacenamiento
  const head = await headObject(parsed.data.raw_mi_key, {
    provider,
    blobUrl: resolvedBlobUrl,
  });
  if (
    !head.exists ||
    head.contentLength === null ||
    head.contentLength > MAX_AUDIO_BYTES ||
    head.contentLength !== parsed.data.bytes
  ) {
    return NextResponse.json(
      { error: "object_verification_failed" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // 2. Verificar integridad SHA-256 leyendo el objeto guardado (<= 750 KB)
  const storedBytes = await getObjectBytes(parsed.data.raw_mi_key, {
    provider,
    blobUrl: resolvedBlobUrl,
  });
  if (storedBytes.byteLength !== parsed.data.bytes) {
    return NextResponse.json(
      { error: "object_size_mismatch" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const computedSha256 = crypto
    .createHash("sha256")
    .update(storedBytes)
    .digest("hex");

  if (!constantTimeEqual(computedSha256, parsed.data.sha256)) {
    return NextResponse.json(
      { error: "sha256_mismatch" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // 3. Transición explícita a 'verified'
  await db
    .update(recordings)
    .set({
      status: "verified",
      sha256Verified: true,
      verifiedAt: new Date(),
      rawMiSha256: computedSha256,
    })
    .where(eq(recordings.id, recordingId));

  return NextResponse.json(
    {
      id: recordingId,
      duplicate: false,
      status: "verified",
      sha256_verified: true,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
