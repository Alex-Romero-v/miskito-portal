import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contributors, inviteLinks, recordings, type StorageProvider } from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import {
  getActiveStorageProvider,
  getObjectBytes,
  headObject,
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
        eq(contributors.inviteLinkId, link.id)
      )
    )
    .limit(1);

  if (!contribRows[0]) {
    return NextResponse.json(
      { error: "invalid_contributor" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Idempotencia por client_uuid
  const existingRows = await db
    .select({
      id: recordings.id,
      status: recordings.status,
      rawMiUrl: recordings.rawMiUrl,
      storageProvider: recordings.storageProvider,
      sha256Verified: recordings.sha256Verified,
    })
    .from(recordings)
    .where(eq(recordings.clientUuid, parsed.data.client_uuid))
    .limit(1);

  const existing = existingRows[0];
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

  const provider: StorageProvider =
    (existing?.storageProvider as StorageProvider | undefined) ??
    getActiveStorageProvider();
  const resolvedBlobUrl = parsed.data.raw_mi_url ?? existing?.rawMiUrl ?? null;

  // Asegurar registro en estado 'received' antes de verificar integridad
  let recordingId = existing?.id;
  if (!recordingId) {
    const inserted = await db
      .insert(recordings)
      .values({
        promptId:
          parsed.data.source_type === "guided" ? parsed.data.prompt_id : null,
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
