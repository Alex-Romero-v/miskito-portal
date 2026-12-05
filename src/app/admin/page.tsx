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

  const kpis = [
    {
      label: "Frases cubiertas",
      value: Number(coveredPrompts),
      href: "/admin/revisar?status=approved",
    },
    {
      label: "Verificadas por revisar",
      value: Number(verifiedCount),
      href: "/admin/revisar?status=verified",
    },
    {
      label: "Aprobadas para exportar",
      value: Number(approvedCount),
      href: "/admin/exportar",
    },
    {
      label: "Crudos listos para purga",
      value: Number(purgeReadyCount),
      href: "/admin/privacidad",
    },
  ];

  return (
    <section className="section-block">
      <p className="eyebrow">Panel general.</p>
      <h1 className="h2">Estado de la recopilación</h1>

      <div className="kpi-grid mt-6">
        {kpis.map((k) => (
          <Link key={k.label} href={k.href} className="card kpi-card">
            <span className="kpi-num">{k.value}</span>
            <span className="kpi-label">{k.label}</span>
          </Link>
        ))}
      </div>

      <p className="lead mt-6">
        Los audios originales se verifican con SHA-256 y solo se purgan físicamente tras anonimizar o confirmar «ELIMINAR».
      </p>

      <div className="card mt-6">
        <h2 className="h3">Cobertura por unidad</h2>
        {unitStats.length === 0 ? (
          <p className="small-copy mt-2">Sin unidades activas todavía.</p>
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
                    <strong>{u.unit_id}</strong>
                    <span className="small-copy">
                      {u.recorded_prompts} / {u.total_prompts}
                    </span>
                  </div>
                  <div className="progress-track mt-2" aria-hidden="true">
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
      </div>
    </section>
  );
}
