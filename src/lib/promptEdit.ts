import { z } from "zod";

/**
 * Lógica pura de edición, versionado y eliminación/desactivación de frases.
 * Separada de la base de datos para poder probarla de forma aislada con Vitest.
 */

export const patchPromptSchema = z
  .object({
    text_mi: z.string().trim().min(1, "El texto en miskito es obligatorio").max(300).optional(),
    text_es: z.string().trim().min(1, "La traducción en español es obligatoria").max(300).optional(),
    unit_id: z.string().trim().min(1, "El tema (unit_id) es obligatorio").max(80).optional(),
    literal_gloss: z.string().trim().max(400).nullable().optional(),
    grammar_note: z.string().trim().max(600).nullable().optional(),
    phonetic_hint: z.string().trim().max(200).nullable().optional(),
    conflict_group_id: z.string().trim().max(80).nullable().optional(),
    order_index: z.coerce.number().int().min(0).optional(),
    target_takes: z.coerce.number().int().min(1).max(50).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (obj) => Object.values(obj).some((v) => v !== undefined),
    { message: "Debes enviar al menos un campo para actualizar." }
  );

export type PatchPromptInput = z.infer<typeof patchPromptSchema>;

export interface PromptTextState {
  textMi: string;
  textEs: string;
  textVersion: number;
  previousTextMi: string | null;
  previousTextEs: string | null;
  textUpdatedAt: Date | null;
}

export interface PromptTextChangeResult {
  textChanged: boolean;
  shouldRecordRevision: boolean;
  nextVersion: number;
  previousTextMi: string | null;
  previousTextEs: string | null;
  textUpdatedAt: Date | null;
}

/**
 * Calcula si el texto en miskito o español cambió y si debe guardarse
 * una revisión histórica (obligatorio cuando la frase ya tiene grabaciones).
 */
export function computePromptTextChange(
  current: PromptTextState,
  next: { textMi?: string; textEs?: string },
  recordingsCount: number,
  now = new Date()
): PromptTextChangeResult {
  const nextMi = next.textMi ?? current.textMi;
  const nextEs = next.textEs ?? current.textEs;
  const textChanged = nextMi !== current.textMi || nextEs !== current.textEs;

  if (!textChanged) {
    return {
      textChanged: false,
      shouldRecordRevision: false,
      nextVersion: current.textVersion,
      previousTextMi: current.previousTextMi,
      previousTextEs: current.previousTextEs,
      textUpdatedAt: current.textUpdatedAt,
    };
  }

  if (recordingsCount > 0) {
    return {
      textChanged: true,
      shouldRecordRevision: true,
      nextVersion: current.textVersion + 1,
      previousTextMi: current.textMi,
      previousTextEs: current.textEs,
      textUpdatedAt: now,
    };
  }

  return {
    textChanged: true,
    shouldRecordRevision: false,
    nextVersion: current.textVersion,
    previousTextMi: current.previousTextMi,
    previousTextEs: current.previousTextEs,
    textUpdatedAt: current.textUpdatedAt,
  };
}

/**
 * Regla de negocio: si la frase ya tiene grabaciones, nunca se borra físicamente,
 * solo se desactiva. Si no tiene grabaciones, se puede eliminar.
 */
export function resolveDeletePromptAction(
  recordingsCount: number
): "deactivate" | "delete" {
  return recordingsCount > 0 ? "deactivate" : "delete";
}

export interface ExportPromptVersionInfo {
  prompt_text_version: number | null;
  prompt_current_text_version: number | null;
  prompt_text_changed_at: string | null;
  prompt_previous_text_mi: string | null;
  prompt_previous_text_es: string | null;
  prompt_text_matches_current: boolean | null;
}

/**
 * Construye los metadatos de versión de texto para la exportación (JSON/CSV/ZIP),
 * permitiendo distinguir si un audio corresponde a la versión actual de la frase
 * o a una versión anterior antes de una edición.
 */
export function describeRecordingPromptVersion(
  rec: {
    prompt_id: string | null;
    prompt_text_version?: number | null;
    text_mi: string;
    text_es: string;
  },
  prompt: {
    text_mi: string | null;
    text_es: string | null;
    text_version?: number | null;
    previous_text_mi?: string | null;
    previous_text_es?: string | null;
    text_updated_at?: Date | string | null;
  } | null
): ExportPromptVersionInfo {
  if (!rec.prompt_id || !prompt || prompt.text_mi === null || prompt.text_es === null) {
    return {
      prompt_text_version: rec.prompt_text_version ?? null,
      prompt_current_text_version: null,
      prompt_text_changed_at: null,
      prompt_previous_text_mi: null,
      prompt_previous_text_es: null,
      prompt_text_matches_current: null,
    };
  }

  const currentVersion = prompt.text_version ?? 1;
  const matchesCurrent =
    rec.text_mi === prompt.text_mi && rec.text_es === prompt.text_es;
  const recordingVersion =
    rec.prompt_text_version ?? (matchesCurrent ? currentVersion : 1);

  const changedAtIso =
    prompt.text_updated_at instanceof Date
      ? prompt.text_updated_at.toISOString()
      : typeof prompt.text_updated_at === "string"
        ? prompt.text_updated_at
        : null;

  return {
    prompt_text_version: recordingVersion,
    prompt_current_text_version: currentVersion,
    prompt_text_changed_at: changedAtIso,
    prompt_previous_text_mi: prompt.previous_text_mi ?? null,
    prompt_previous_text_es: prompt.previous_text_es ?? null,
    prompt_text_matches_current: matchesCurrent,
  };
}
