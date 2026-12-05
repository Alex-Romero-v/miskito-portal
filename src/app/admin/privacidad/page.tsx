import { redirect } from "next/navigation";
import { and, desc, eq, isNotNull, or } from "drizzle-orm";
import { getAdminSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { contributors, recordings } from "@/lib/schema";
import PrivacyClient from "./PrivacyClient";

export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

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

  return (
    <PrivacyClient
      items={rows.map((r) => ({
        ...r,
        anon_engine: r.deleted_at ? "Papelera (borrado lógico)" : r.anon_engine,
        created_at: r.created_at.toISOString(),
      }))}
    />
  );
}
