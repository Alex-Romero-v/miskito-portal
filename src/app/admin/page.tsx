import Link from "next/link";
import { redirect } from "next/navigation";
import { and, count, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getAdminSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { prompts, recordings } from "@/lib/schema";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  const db = getDb();
  const [
    coveredPromptsRows,
    verifiedRows,
    approvedRows,
    purgeReadyRows,
    unitStats,
  ] = await Promise.all([
    db
      .select({ value: sql<number>`count(distinct ${recordings.promptId})::int` })
      .from(recordings)
      .where(and(isNotNull(recordings.promptId), isNull(recordings.deletedAt))),
    db
      .select({ value: count() })
      .from(recordings)
      .where(and(eq(recordings.status, "verified"), isNull(recordings.deletedAt))),
    db
      .select({ value: count() })
      .from(recordings)
      .where(and(eq(recordings.status, "approved"), isNull(recordings.deletedAt))),
    db
      .select({ value: count() })
      .from(recordings)
      .where(
        and(
          or(eq(recordings.status, "anonymized"), isNotNull(recordings.deletedAt)),
          isNotNull(recordings.rawMiKey)
        )
      ),
    db
      .select({
        unit_id: prompts.unitId,
        total_prompts: sql<number>`count(distinct ${prompts.id})::int`,
        recorded_prompts: sql<number>`count(distinct ${recordings.promptId}) filter (where ${recordings.deletedAt} is null)::int`,
      })
      .from(prompts)
      .leftJoin(recordings, eq(recordings.promptId, prompts.id))
      .where(eq(prompts.isActive, true))
      .groupBy(prompts.unitId),
  ]);

  const coveredPrompts = coveredPromptsRows[0]?.value ?? 0;
  const verifiedCount = verifiedRows[0]?.value ?? 0;
  const approvedCount = approvedRows[0]?.value ?? 0;
  const purgeReadyCount = purgeReadyRows[0]?.value ?? 0;

  const totalActivePrompts = unitStats.reduce((acc, u) => acc + u.total_prompts, 0);

  const kpis = [
    {
      label: "Por revisar",
      value: Number(verifiedCount),
      href: "/admin/revisar",
    },
    {
      label: "Aprobadas",
      value: Number(approvedCount),
      href: "/admin/exportar",
    },
    {
      label: totalActivePrompts > 0 ? `Frases de ${totalActivePrompts}` : "Frases",
      value: Number(coveredPrompts),
      href: "/admin/frases",
    },
  ];

  return (
    <section className="section-block">
      <h1 className="admin-title">Inicio</h1>

      <div className="kpi-grid-3 mt-4">
        {kpis.map((k) => (
          <Link key={k.href} href={k.href} className="kpi-tile">
            <strong>{k.value}</strong>
            <span>{k.label}</span>
          </Link>
        ))}
      </div>

      {Number(purgeReadyCount) > 0 && (
        <p className="small-copy mt-4">
          {Number(purgeReadyCount)} voces originales listas para borrar ·{" "}
          <Link href="/admin/exportar#privacidad">Privacidad</Link>
        </p>
      )}

      <h2 className="h3 mt-6">Avance por tema</h2>
      {unitStats.length === 0 ? (
        <p className="small-copy mt-2">
          Sin frases activas. <Link href="/admin/frases">Importar frases</Link>
        </p>
      ) : (
        <div className="unit-list mt-4">
          {unitStats.map((u) => {
            const ratio =
              u.total_prompts > 0
                ? Math.min(1, u.recorded_prompts / u.total_prompts)
                : 0;
            return (
              <div key={u.unit_id} className="unit-row">
                <div className="row-between">
                  <span className="small-copy">{u.unit_id}</span>
                  <span className="small-copy">
                    {u.recorded_prompts} / {u.total_prompts}
                  </span>
                </div>
                <div className="progress-track mt-1" aria-hidden="true">
                  <div
                    className="progress-fill"
                    style={{ transform: `scaleX(${ratio})` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
