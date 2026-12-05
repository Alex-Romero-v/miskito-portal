import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { recordings, type StorageProvider } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { presignGetObject } from "@/lib/storage";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json(
      { error: "invalid_id" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const rows = await db
    .select({
      rawMiKey: recordings.rawMiKey,
      rawMiUrl: recordings.rawMiUrl,
      rawMiMime: recordings.rawMiMime,
      rawMiMs: recordings.rawMiMs,
      storageProvider: recordings.storageProvider,
    })
    .from(recordings)
    .where(eq(recordings.id, id))
    .limit(1);

  const rec = rows[0];
  if (!rec) {
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!rec.rawMiKey) {
    return NextResponse.json(
      { error: "raw_purged" },
      { status: 410, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { url, expiresAt } = await presignGetObject({
    key: rec.rawMiKey,
    provider: rec.storageProvider as StorageProvider,
    blobUrl: rec.rawMiUrl,
    expiresInSeconds: 600,
  });

  return NextResponse.json(
    {
      url,
      expires_at: expiresAt,
      mime: rec.rawMiMime,
      ms: rec.rawMiMs,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
