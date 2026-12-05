import { and, desc, eq, isNotNull, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contributors, recordings } from "@/lib/schema";

/** Grabaciones anonimizadas o en papelera que aún conservan el audio original. */
export async function getPurgeCandidates() {
  const db = getDb();
  const rows = await db
    .select({
      id: recordings.id,
      anon_code: contributors.anonCode,
      text_mi: recordings.textMi,
      raw_mi_bytes: recordings.rawMiBytes,
      anon_engine: recordings.anonEngine,
      deleted_at: recordings.deletedAt,
      created_at: recordings.createdAt,
    })
    .from(recordings)
    .innerJoin(contributors, eq(recordings.contributorId, contributors.id))
    .where(
      and(
        or(eq(recordings.status, "anonymized"), isNotNull(recordings.deletedAt)),
        isNotNull(recordings.rawMiKey)
      )
    )
    .orderBy(desc(recordings.createdAt));

  return rows.map((r) => ({
    id: r.id,
    anon_code: r.anon_code,
    text_mi: r.text_mi,
    raw_mi_bytes: r.raw_mi_bytes,
    anon_engine: r.deleted_at ? "Papelera" : r.anon_engine,
    created_at: r.created_at.toISOString(),
  }));
}
