import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLog, recordings } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { deleteObject } from "@/lib/storage";
import { purgeRawSchema } from "@/lib/validate";

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const dryRun = req.nextUrl.searchParams.get("dry_run") === "1";

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  let ids: string[] | undefined;
  if (!dryRun) {
    const parsed = purgeRawSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "confirmation_required" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    ids = parsed.data.ids;
  } else if (
    body &&
    typeof body === "object" &&
    "ids" in body &&
    Array.isArray((body as { ids?: unknown }).ids)
  ) {
    ids = (body as { ids: string[] }).ids.filter((x) => typeof x === "string");
  }

  const db = getDb();
  const baseCond = and(
    eq(recordings.status, "anonymized"),
    isNotNull(recordings.rawMiKey)
  );
  const whereClause =
    ids && ids.length > 0 ? and(baseCond, inArray(recordings.id, ids)) : baseCond;

  const targets = await db
    .select({
      id: recordings.id,
      rawMiKey: recordings.rawMiKey,
      rawMiBytes: recordings.rawMiBytes,
    })
    .from(recordings)
    .where(whereClause);

  if (dryRun) {
    const totalBytes = targets.reduce((acc, r) => acc + (r.rawMiBytes ?? 0), 0);
    return NextResponse.json(
      {
        dry_run: true,
        eligible_count: targets.length,
        total_bytes: totalBytes,
        ids: targets.map((t) => t.id),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const purgedIds: string[] = [];
  const failedIds: string[] = [];
  const purgedAt = new Date();

  for (const item of targets) {
    if (!item.rawMiKey) continue;
    try {
      await deleteObject(item.rawMiKey);
      await db
        .update(recordings)
        .set({ rawMiKey: null, rawPurgedAt: purgedAt })
        .where(eq(recordings.id, item.id));
      purgedIds.push(item.id);
    } catch {
      failedIds.push(item.id);
    }
  }

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "purge",
    detail: {
      purged_count: purgedIds.length,
      failed_count: failedIds.length,
    },
  });

  return NextResponse.json(
    {
      purged_count: purgedIds.length,
      failed_ids: failedIds,
      purged_at: purgedAt.toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
