import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLog, recordings, type StorageProvider } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { deleteObject } from "@/lib/storage";
import { purgeRawSchema, UUID_REGEX } from "@/lib/validate";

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
  let includeDeleted = true;
  if (!dryRun) {
    const parsed = purgeRawSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "confirmation_required" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    ids = parsed.data.ids;
    includeDeleted = parsed.data.include_deleted;
  } else if (body && typeof body === "object") {
    if ("ids" in body && Array.isArray((body as { ids?: unknown }).ids)) {
      ids = (body as { ids: unknown[] }).ids
        .filter((x): x is string => typeof x === "string" && UUID_REGEX.test(x))
        .slice(0, 500);
    }
    if (
      "include_deleted" in body &&
      typeof (body as { include_deleted?: unknown }).include_deleted === "boolean"
    ) {
      includeDeleted = (body as { include_deleted: boolean }).include_deleted;
    }
  }

  const db = getDb();
  const eligibilityCond = includeDeleted
    ? or(eq(recordings.status, "anonymized"), isNotNull(recordings.deletedAt))
    : eq(recordings.status, "anonymized");

  const baseCond = and(eligibilityCond, isNotNull(recordings.rawMiKey));
  const whereClause =
    ids && ids.length > 0 ? and(baseCond, inArray(recordings.id, ids)) : baseCond;

  const targets = await db
    .select({
      id: recordings.id,
      rawMiKey: recordings.rawMiKey,
      rawMiUrl: recordings.rawMiUrl,
      rawMiBytes: recordings.rawMiBytes,
      storageProvider: recordings.storageProvider,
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
      await deleteObject(item.rawMiKey, {
        provider: item.storageProvider as StorageProvider,
        blobUrl: item.rawMiUrl,
      });
      await db
        .update(recordings)
        .set({ rawMiKey: null, rawMiUrl: null, rawPurgedAt: purgedAt })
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
