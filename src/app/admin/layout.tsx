import { and, count, eq, isNull } from "drizzle-orm";
import { getAdminSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { recordings } from "@/lib/schema";
import AdminNav from "./AdminNav";

export const dynamic = "force-dynamic";

async function countPendingReview(): Promise<number> {
  try {
    const rows = await getDb()
      .select({ value: count() })
      .from(recordings)
      .where(and(eq(recordings.status, "verified"), isNull(recordings.deletedAt)));
    return Number(rows[0]?.value ?? 0);
  } catch {
    return 0;
  }
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getAdminSession();
  if (!session) {
    return <>{children}</>;
  }
  const pendingReview = await countPendingReview();

  return (
    <div className="admin-root">
      <AdminNav email={session.email} pendingReview={pendingReview} />
      <main className="page-shell admin-main">{children}</main>
    </div>
  );
}
