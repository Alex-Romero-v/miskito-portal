import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { inviteLinks, prompts } from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import { MAX_AUDIO_BYTES, MAX_AUDIO_MS } from "@/lib/validate";
import { STRINGS } from "@/lib/strings.es";
import Recorder from "./Recorder";

export const dynamic = "force-dynamic";

export default async function RecordPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  if (!token || token.length < 6 || token.length > 64) {
    return (
      <main className="page-shell">
        <section className="screen screen-center">
          <p className="eyebrow">{STRINGS.appName}.</p>
          <h1 className="title-xl">{STRINGS.invalidLinkTitle}</h1>
          <p className="lead mt-3">{STRINGS.invalidLinkBody}</p>
        </section>
      </main>
    );
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(inviteLinks)
    .where(eq(inviteLinks.token, token))
    .limit(1);

  const link = rows[0];
  if (
    !link ||
    !constantTimeEqual(link.token, token) ||
    !link.isActive ||
    (link.expiresAt && link.expiresAt.getTime() <= Date.now())
  ) {
    return (
      <main className="page-shell">
        <section className="screen screen-center">
          <p className="eyebrow">{STRINGS.appName}.</p>
          <h1 className="title-xl">{STRINGS.invalidLinkTitle}</h1>
          <p className="lead mt-3">{STRINGS.invalidLinkBody}</p>
        </section>
      </main>
    );
  }

  const initialPrompts = await db
    .select({
      id: prompts.id,
      unit_id: prompts.unitId,
      order_index: prompts.orderIndex,
      text_es: prompts.textEs,
      text_mi: prompts.textMi,
      phonetic_hint: prompts.phoneticHint,
    })
    .from(prompts)
    .where(eq(prompts.isActive, true))
    .orderBy(asc(prompts.unitId), asc(prompts.orderIndex), asc(prompts.id))
    // v3: el colaborador explora y elige; se envían todas las activas.
    // v5: el tope de 500 recortaba en silencio el banco de frases («1/500»); se sube a 3000
    // (≈ 12 KB gzip por cada 500 frases; la lista del cliente está virtualizada).
    .limit(3000);

  return (
    <Recorder
      token={token}
      initialPrompts={initialPrompts}
      maxBytes={MAX_AUDIO_BYTES}
      maxMs={MAX_AUDIO_MS}
    />
  );
}
