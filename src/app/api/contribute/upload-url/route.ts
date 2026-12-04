import { NextRequest, NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contributors, inviteLinks, recordings } from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import { checkRateLimit, extractClientIp } from "@/lib/rateLimit";
import { buildRawKey, presignPutObject } from "@/lib/storage";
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

  if (link.maxRecordings !== null) {
    const recCountRows = await db
      .select({ value: count() })
      .from(recordings)
      .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
      .where(eq(contributors.inviteLinkId, link.id));
    const recCount = recCountRows[0]?.value ?? 0;
    if (Number(recCount) >= link.maxRecordings) {
      return NextResponse.json(
        { error: "link_quota_reached" },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const key = buildRawKey(parsed.data.client_uuid, normalizedMime);
  const { url, expiresAt } = await presignPutObject({
    key,
    contentType: normalizedMime,
    contentLength: parsed.data.bytes,
    expiresInSeconds: 300,
  });

  return NextResponse.json(
    { upload_url: url, key, expires_at: expiresAt, content_type: normalizedMime },
    { headers: { "Cache-Control": "no-store" } }
  );
}
