import { NextRequest, NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contributors, inviteLinks } from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import { checkRateLimit, extractClientIp } from "@/lib/rateLimit";
import { generateAnonCode, registerSchema, UUID_REGEX } from "@/lib/validate";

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

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = extractClientIp(req.headers);
  const rl = await checkRateLimit({
    scope: "register",
    identifier: `${parsed.data.token}:${ip}`,
    limit: 5,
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
  const rows = await db
    .select()
    .from(inviteLinks)
    .where(eq(inviteLinks.token, parsed.data.token))
    .limit(1);

  const link = rows[0];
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

  // Idempotencia opcional mediante x-client-uuid restringida al mismo enlace de invitación
  const clientUuid = req.headers.get("x-client-uuid")?.trim();
  const validClientUuid =
    clientUuid && UUID_REGEX.test(clientUuid) ? clientUuid : undefined;

  if (validClientUuid) {
    const existing = await db
      .select({
        id: contributors.id,
        anonCode: contributors.anonCode,
        inviteLinkId: contributors.inviteLinkId,
      })
      .from(contributors)
      .where(
        and(
          eq(contributors.id, validClientUuid),
          eq(contributors.inviteLinkId, link.id)
        )
      )
      .limit(1);
    if (existing[0]) {
      return NextResponse.json(
        { contributor_id: existing[0].id, anon_code: existing[0].anonCode },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  if (link.maxContributors !== null) {
    const countRows = await db
      .select({ value: count() })
      .from(contributors)
      .where(eq(contributors.inviteLinkId, link.id));
    const currentCount = countRows[0]?.value ?? 0;
    if (Number(currentCount) >= link.maxContributors) {
      return NextResponse.json(
        { error: "link_quota_reached" },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const dialect =
    parsed.data.dialect_region && parsed.data.dialect_region !== "no_indicar"
      ? parsed.data.dialect_region
      : null;

  for (let attempt = 0; attempt < 6; attempt++) {
    const anonCode = generateAnonCode();
    try {
      const inserted = await db
        .insert(contributors)
        .values({
          ...(validClientUuid ? { id: validClientUuid } : {}),
          inviteLinkId: link.id,
          anonCode,
          dialectRegion: dialect,
          consentGiven: true,
          consentAt: new Date(),
        })
        .returning({ id: contributors.id, anonCode: contributors.anonCode });

      const row = inserted[0]!;
      return NextResponse.json(
        { contributor_id: row.id, anon_code: row.anonCode },
        { status: 201, headers: { "Cache-Control": "no-store" } }
      );
    } catch {
      // Reintenta ante colisión de anon_code
    }
  }

  return NextResponse.json(
    { error: "server_error" },
    { status: 500, headers: { "Cache-Control": "no-store" } }
  );
}
