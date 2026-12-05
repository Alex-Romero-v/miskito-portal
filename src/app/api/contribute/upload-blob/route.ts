import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { recordings } from "@/lib/schema";
import {
  putVercelBlobObject,
  verifyBlobUploadSignature,
} from "@/lib/storage";
import { MAX_AUDIO_BYTES, normalizeAudioMime, UUID_REGEX } from "@/lib/validate";

const TERMINAL_STATUSES = new Set(["verified", "approved", "anonymized", "rejected"]);

/**
 * Endpoint firmado para subir audios <= 750 KB a Vercel Blob cuando
 * STORAGE_PROVIDER=vercel_blob. La firma HMAC reemplaza la presigned PUT URL.
 */
export async function PUT(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const key = sp.get("key") ?? "";
  const ct = sp.get("ct") ?? "";
  const lenStr = sp.get("len") ?? "";
  const cid = sp.get("cid") ?? "";
  const expStr = sp.get("exp") ?? "";
  const sig = sp.get("sig") ?? "";

  const expectedLen = Number.parseInt(lenStr, 10);
  const expSec = Number.parseInt(expStr, 10);

  if (
    !key ||
    !sig ||
    !Number.isFinite(expectedLen) ||
    expectedLen <= 0 ||
    expectedLen > MAX_AUDIO_BYTES
  ) {
    return NextResponse.json(
      { error: "invalid_upload_params" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const normalizedMime = normalizeAudioMime(ct);
  if (!normalizedMime) {
    return NextResponse.json(
      { error: "unsupported_mime" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const valid = verifyBlobUploadSignature({
    key,
    contentType: normalizedMime,
    contentLength: expectedLen,
    clientUuid: cid,
    expiresEpochSec: expSec,
    signature: sig,
  });

  if (!valid) {
    return NextResponse.json(
      { error: "invalid_or_expired_signature" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Rechazar temprano si Content-Length declarado excede el límite
  const declaredLenHeader = req.headers.get("content-length");
  if (declaredLenHeader) {
    const declaredLen = Number.parseInt(declaredLenHeader, 10);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "payload_too_large" },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  // Evitar sobrescribir grabaciones ya verificadas/aprobadas por reenvío de URL firmada
  if (UUID_REGEX.test(cid)) {
    const db = getDb();
    const existing = await db
      .select({ status: recordings.status })
      .from(recordings)
      .where(eq(recordings.clientUuid, cid))
      .limit(1);
    if (existing[0] && TERMINAL_STATUSES.has(existing[0].status)) {
      return NextResponse.json(
        { error: "already_confirmed" },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength !== expectedLen || bytes.byteLength > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "content_length_mismatch" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const uploaded = await putVercelBlobObject({
    key,
    body: bytes,
    contentType: normalizedMime,
  });

  if (UUID_REGEX.test(cid)) {
    const db = getDb();
    await db
      .update(recordings)
      .set({ rawMiUrl: uploaded.url, storageProvider: "vercel_blob" })
      .where(eq(recordings.clientUuid, cid));
  }

  return NextResponse.json(
    { ok: true, url: uploaded.url, pathname: uploaded.pathname },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
