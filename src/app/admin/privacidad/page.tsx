import { redirect } from "next/navigation";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getAdminSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { recordings } from "@/lib/schema";
import AnonymizeStep from "./AnonymizeStep";
import PrivacyClient from "./PrivacyClient";
import { getPurgeCandidates } from "./data";

export const dynamic = "force-dynamic";

/** v5: Privacidad vuelve a ser una sección propia (antes estaba plegada dentro de Exportar). */
export default async function PrivacyPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  const db = getDb();
  const [approved, purgeItems] = await Promise.all([
    db
      .select({ id: recordings.id, rawMiBytes: recordings.rawMiBytes })
      .from(recordings)
      .where(
        and(eq(recordings.status, "approved"), isNotNull(recordings.rawMiKey), isNull(recordings.deletedAt))
      ),
    getPurgeCandidates(),
  ]);
  const totalBytes = approved.reduce((acc, r) => acc + (r.rawMiBytes ?? 0), 0);

  return (
    <section className="screen">
      <header className="page-head">
        <div>
          <h1 className="admin-title">Privacidad</h1>
          <p>
            Después de exportar y anonimizar en tu equipo: primero márcalas como anonimizadas y luego
            borra las voces originales.
          </p>
        </div>
      </header>

      <div className="panel">
        <h2 className="panel-title">1. Marcar como anonimizadas</h2>
        <AnonymizeStep approvedIds={approved.map((r) => r.id)} totalBytes={totalBytes} />
      </div>

      <div className="panel">
        <h2 className="panel-title">2. Borrar voces originales</h2>
        <PrivacyClient items={purgeItems} />
      </div>
    </section>
  );
}
