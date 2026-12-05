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
        <section className="section-block">
          <p className="eyebrow">{STRINGS.appName}.</p>
          <h1 className="h2">{STRINGS.invalidLinkTitle}</h1>
          <p className="lead">{STRINGS.invalidLinkBody}</p>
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
        <section className="section-block">
          <p className="eyebrow">{STRINGS.appName}.</p>
          <h1 className="h2">{STRINGS.invalidLinkTitle}</h1>
          <p className="lead">{STRINGS.invalidLinkBody}</p>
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
    // v3: el colaborador explora y elige; se envían todas las activas (con tope de seguridad).
    .limit(500);

  return (
    <Recorder
      token={token}
      initialPrompts={initialPrompts}
      maxBytes={MAX_AUDIO_BYTES}
      maxMs={MAX_AUDIO_MS}
    />
  );
}
