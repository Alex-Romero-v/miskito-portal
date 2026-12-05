import { redirect } from "next/navigation";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getAdminSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { recordings } from "@/lib/schema";
import { getPurgeCandidates } from "../privacidad/data";
import PrivacyClient from "../privacidad/PrivacyClient";
import ExportClient from "./ExportClient";

export const dynamic = "force-dynamic";

export default async function ExportPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  const db = getDb();
  const [approved, purgeItems] = await Promise.all([
    db
      .select({
        id: recordings.id,
        rawMiBytes: recordings.rawMiBytes,
      })
      .from(recordings)
      .where(
        and(
          eq(recordings.status, "approved"),
          isNotNull(recordings.rawMiKey),
          isNull(recordings.deletedAt)
        )
      ),
    getPurgeCandidates(),
  ]);

  const totalBytes = approved.reduce((acc, r) => acc + (r.rawMiBytes ?? 0), 0);

  return (
    <ExportClient
      approvedIds={approved.map((r) => r.id)}
      approvedCount={approved.length}
      totalBytes={totalBytes}
      purgeCount={purgeItems.length}
    >
      <PrivacyClient items={purgeItems} />
    </ExportClient>
  );
}
