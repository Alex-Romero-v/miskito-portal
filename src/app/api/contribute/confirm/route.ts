import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contributors, inviteLinks, recordings } from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import { headObject } from "@/lib/storage";
import { confirmRecordingSchema, MAX_AUDIO_BYTES, normalizeAudioMime } from "@/lib/validate";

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
  const existing = await db
    .select({ id: recordings.id })
    .from(recordings)
    .where(eq(recordings.clientUuid, parsed.data.client_uuid))
    .limit(1);

  if (existing[0]) {
    return NextResponse.json(
      { id: existing[0].id, duplicate: true },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Verificar que el objeto exista en R2 y su tamaño coincida
  const head = await headObject(parsed.data.raw_mi_key);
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

  const inserted = await db
    .insert(recordings)
    .values({
      promptId: parsed.data.source_type === "guided" ? parsed.data.prompt_id : null,
      contributorId: parsed.data.contributor_id,
      sourceType: parsed.data.source_type,
      textEs: parsed.data.text_es,
      textMi: parsed.data.text_mi,
      rawMiKey: parsed.data.raw_mi_key,
      rawMiMime: normalizedMime,
      rawMiBytes: parsed.data.bytes,
      rawMiMs: parsed.data.ms,
      status: "pending",
      clientUuid: parsed.data.client_uuid,
    })
    .returning({ id: recordings.id });

  return NextResponse.json(
    { id: inserted[0]!.id, duplicate: false },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
