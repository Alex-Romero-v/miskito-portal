import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, isNull, notInArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contributors, inviteLinks, prompts, recordings } from "@/lib/schema";
import { constantTimeEqual } from "@/lib/auth";
import { MAX_AUDIO_BYTES, MAX_AUDIO_MS, UUID_REGEX } from "@/lib/validate";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim() ?? "";
  const contributorId = req.nextUrl.searchParams.get("contributor_id")?.trim() ?? "";

  if (token.length < 6 || token.length > 64) {
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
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
    return NextResponse.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  let excludedPromptIds: string[] = [];
  if (UUID_REGEX.test(contributorId)) {
    const contrib = await db
      .select({ id: contributors.id })
      .from(contributors)
      .where(
        and(
          eq(contributors.id, contributorId),
          eq(contributors.inviteLinkId, link.id)
        )
      )
      .limit(1);

    if (contrib[0]) {
      const done = await db
        .select({ promptId: recordings.promptId })
        .from(recordings)
        .where(
          and(
            eq(recordings.contributorId, contributorId),
            isNull(recordings.deletedAt)
          )
        );
      excludedPromptIds = done
        .map((r) => r.promptId)
        .filter((id): id is string => Boolean(id));
    }
  }

  // v5 (aditivo): `fields=done` evita consultar y enviar frases que el grabador ya tiene.
  if (req.nextUrl.searchParams.get("fields") === "done") {
    return NextResponse.json(
      { done_prompt_ids: Array.from(new Set(excludedPromptIds)) },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const queue = await db
    .select({
      id: prompts.id,
      unit_id: prompts.unitId,
      order_index: prompts.orderIndex,
      text_es: prompts.textEs,
      text_mi: prompts.textMi,
      phonetic_hint: prompts.phoneticHint,
    })
    .from(prompts)
    .where(
      excludedPromptIds.length > 0
        ? and(eq(prompts.isActive, true), notInArray(prompts.id, excludedPromptIds))
        : eq(prompts.isActive, true)
    )
    .orderBy(asc(prompts.orderIndex), asc(prompts.id))
    .limit(40);

  return NextResponse.json(
    {
      link_label: link.label,
      prompts: queue,
      // v3 (aditivo): frases que este colaborador ya grabó, para marcarlas como hechas.
      done_prompt_ids: Array.from(new Set(excludedPromptIds)),
      limits: {
        max_bytes: MAX_AUDIO_BYTES,
        max_ms: MAX_AUDIO_MS,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
