import Link from "next/link";
import { redirect } from "next/navigation";
import { and, count, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getAdminSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { inviteLinks, prompts, recordings } from "@/lib/schema";
import { unitLabel } from "@/lib/promptPicker";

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
    activeLinksRows,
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
    db
      .select({ value: count() })
      .from(inviteLinks)
      .where(
        and(
          eq(inviteLinks.isActive, true),
          or(isNull(inviteLinks.expiresAt), gt(inviteLinks.expiresAt, new Date()))
        )
      ),
  ]);

  const coveredPrompts = Number(coveredPromptsRows[0]?.value ?? 0);
  const verifiedCount = Number(verifiedRows[0]?.value ?? 0);
  const approvedCount = Number(approvedRows[0]?.value ?? 0);
  const purgeReadyCount = Number(purgeReadyRows[0]?.value ?? 0);
  const activeLinks = Number(activeLinksRows[0]?.value ?? 0);

  const totalActivePrompts = unitStats.reduce((acc, u) => acc + Number(u.total_prompts), 0);
  const pendingPrompts = Math.max(0, totalActivePrompts - coveredPrompts);
  const units = [...unitStats]
    .map((u) => ({
      id: u.unit_id,
      label: unitLabel(u.unit_id),
      total: Number(u.total_prompts),
      done: Number(u.recorded_prompts),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));

  // Siguiente acción sugerida (una sola, la más útil)
  const next =
    verifiedCount > 0
      ? {
          title: `${verifiedCount} ${verifiedCount === 1 ? "grabación" : "grabaciones"} por revisar`,
          body: "Escucha, corrige el texto si hace falta y aprueba o rechaza.",
          href: "/admin/revisar",
          cta: "Empezar a revisar",
        }
      : totalActivePrompts === 0
        ? {
            title: "Aún no hay frases",
            body: "Importa un CSV o JSON con las frases que se van a grabar.",
            href: "/admin/frases",
            cta: "Importar frases",
          }
        : activeLinks === 0
          ? {
              title: "No hay enlaces activos",
              body: "Crea un enlace para que las personas puedan grabar.",
              href: "/admin/enlaces",
              cta: "Crear enlace",
            }
          : approvedCount > 0
            ? {
                title: `${approvedCount} aprobadas listas para exportar`,
                body: "Descarga el lote en ZIP para anonimizarlo en tu equipo.",
                href: "/admin/exportar",
                cta: "Exportar",
              }
            : {
                title: "Todo al día",
                body: "Comparte un enlace para recibir más voces.",
                href: "/admin/enlaces",
                cta: "Ver enlaces",
              };

  const kpis = [
    { label: "Por revisar", value: verifiedCount, href: "/admin/revisar", accent: verifiedCount > 0 },
    { label: "Aprobadas", value: approvedCount, href: "/admin/exportar", accent: false },
    {
      label: "Frases pendientes",
      value: pendingPrompts,
      sub: `de ${totalActivePrompts}`,
      href: "/admin/frases",
      accent: false,
    },
    { label: "Enlaces activos", value: activeLinks, href: "/admin/enlaces", accent: false },
  ];

  return (
    <section className="screen">
      <header className="page-head">
        <div>
          <h1 className="admin-title">Inicio.</h1>
          <p>Resumen del proyecto y lo siguiente por hacer.</p>
        </div>
      </header>

      <div className="next-action">
        <div>
          <h2>{next.title}</h2>
          <p>{next.body}</p>
        </div>
        <Link href={next.href} className="btn-primary">
          {next.cta}
        </Link>
      </div>

      <div className="kpi-grid mt-4">
        {kpis.map((k) => (
          <Link key={k.label} href={k.href} className={`kpi-tile${k.accent ? " is-accent" : ""}`}>
            <span className="kpi-label">{k.label}</span>
            <strong>{k.value}</strong>
            {k.sub ? <span>{k.sub}</span> : null}
          </Link>
        ))}
      </div>

      {purgeReadyCount > 0 && (
        <p className="notice notice-info mt-4">
          {purgeReadyCount} voces originales listas para borrar ·{" "}
          <Link href="/admin/privacidad">Ir a Privacidad</Link>
        </p>
      )}

      <div className="panel mt-6">
        <h2 className="panel-title">Avance por tema</h2>
        {units.length === 0 ? (
          <p className="small-copy">
            Sin frases activas. <Link href="/admin/frases">Importar frases</Link>
          </p>
        ) : (
          <div className="unit-list">
            {units.map((u) => {
              const ratio = u.total > 0 ? Math.min(1, u.done / u.total) : 0;
              return (
                <div key={u.id} className="unit-row">
                  <div className="row-between small-copy">
                    <span>{u.label}</span>
                    <span>
                      {u.done} / {u.total}
                    </span>
                  </div>
                  <div className="progress-track mt-1" aria-hidden="true">
                    <div className="progress-fill" style={{ transform: `scaleX(${ratio})` }} />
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
