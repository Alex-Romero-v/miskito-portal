import { z } from "zod";
import { RECORDING_STATUSES } from "./schema";
export { patchPromptSchema } from "./promptEdit";

export const MAX_AUDIO_BYTES = 768_000; // 750 KB
export const MAX_AUDIO_MS = 15_500; // 15 s + tolerancia de 0.5 s
export const MIN_AUDIO_MS = 300;
export const SHA256_REGEX = /^[0-9a-f]{64}$/;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ALLOWED_AUDIO_MIMES = [
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
] as const;

export function normalizeAudioMime(rawMime: string): string | null {
  const base = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/x-m4a") return "audio/mp4";
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if ((ALLOWED_AUDIO_MIMES as readonly string[]).includes(base)) {
    return base;
  }
  return null;
}

/**
 * Parsea un parámetro de fecha límite superior ("to"): si viene solo como fecha
 * YYYY-MM-DD, lo ajusta al final del día UTC para no excluir grabaciones de ese día.
 */
export function parseEndDateParam(raw: string | null | undefined): Date | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const end = new Date(`${trimmed}T23:59:59.999Z`);
    return Number.isNaN(end.getTime()) ? null : end;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export const deviceInfoSchema = z
  .object({
    platform: z.string().max(60).optional(),
    ua_short: z.string().max(120).optional(),
    memory_gb: z.number().min(0).max(128).nullable().optional(),
    connection: z.string().max(24).nullable().optional(),
    recorder_mode: z
      .enum(["mediarecorder", "wav_fallback", "file_upload"])
      .optional(),
    screen: z.string().max(24).optional(),
  })
  .strict();

export const registerSchema = z.object({
  token: z.string().min(6).max(64),
  consent_given: z.literal(true),
  dialect_region: z
    .enum(["wangki", "tasba_pri", "litoral", "urbano", "no_indicar"])
    .optional(),
});

export const uploadUrlSchema = z.object({
  token: z.string().min(6).max(64),
  contributor_id: z.string().uuid(),
  client_uuid: z.string().uuid(),
  mime: z.string().min(5).max(80),
  bytes: z.number().int().min(100).max(MAX_AUDIO_BYTES),
  ms: z.number().int().min(MIN_AUDIO_MS).max(MAX_AUDIO_MS),
  sha256: z.string().toLowerCase().regex(SHA256_REGEX).optional(),
  prompt_id: z.string().min(1).max(80).nullable().optional(),
  source_type: z.enum(["guided", "community_submission"]).optional(),
  text_es: z.string().trim().min(1).max(300).optional(),
  text_mi: z.string().trim().min(1).max(300).optional(),
  device_info: deviceInfoSchema.optional(),
  recorded_at: z.string().datetime().optional(),
});

export const confirmRecordingSchema = z.object({
  token: z.string().min(6).max(64),
  contributor_id: z.string().uuid(),
  client_uuid: z.string().uuid(),
  prompt_id: z.string().min(1).max(80).nullable(),
  source_type: z.enum(["guided", "community_submission"]),
  text_es: z.string().trim().min(1).max(300),
  text_mi: z.string().trim().min(1).max(300),
  raw_mi_key: z
    .string()
    .regex(/^raw_mi\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.[a-z0-9]{2,4}$/i),
  raw_mi_url: z.string().url().max(600).optional().nullable(),
  mime: z.string().min(5).max(80),
  bytes: z.number().int().min(100).max(MAX_AUDIO_BYTES),
  ms: z.number().int().min(MIN_AUDIO_MS).max(MAX_AUDIO_MS),
  sha256: z.string().toLowerCase().regex(SHA256_REGEX),
  device_info: deviceInfoSchema.optional(),
  recorded_at: z.string().datetime().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(200),
  totp: z.string().trim().regex(/^\d{6}$/).optional(),
});

export const patchRecordingSchema = z.object({
  status: z.enum(RECORDING_STATUSES).optional(),
  text_mi: z.string().trim().min(1).max(300).optional(),
  text_es: z.string().trim().min(1).max(300).optional(),
  literal_gloss: z.string().trim().max(400).nullable().optional(),
  grammar_note: z.string().trim().max(600).nullable().optional(),
  review_notes: z.string().trim().max(600).nullable().optional(),
  anon_engine: z.enum(["seed_vc_v1_xlsr", "rvc_v2_local"]).nullable().optional(),
  restore: z.boolean().optional(),
});

export const batchPatchRecordingsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  status: z.enum(["verified", "approved", "anonymized", "rejected"]),
  anon_engine: z.enum(["seed_vc_v1_xlsr", "rvc_v2_local"]).optional(),
});

export const purgeRawSchema = z.object({
  ids: z.array(z.string().uuid()).max(500).optional(),
  include_deleted: z.boolean().optional().default(true),
  confirm: z.literal("ELIMINAR"),
});

export const createLinkSchema = z.object({
  label: z.string().trim().min(2).max(120),
  expires_at: z.string().datetime().nullable().optional(),
  max_contributors: z.number().int().min(1).max(10000).nullable().optional(),
  max_recordings: z.number().int().min(1).max(100000).nullable().optional(),
});

export const patchLinkSchema = z.object({
  id: z.string().uuid(),
  is_active: z.boolean(),
});

export const promptRowSchema = z.object({
  id: z.string().trim().min(1).max(80),
  unit_id: z.string().trim().min(1).max(80),
  order_index: z.coerce.number().int().min(0).default(0),
  text_es: z.string().trim().min(1).max(300),
  text_mi: z.string().trim().min(1).max(300),
  literal_gloss: z.string().trim().max(400).optional().nullable(),
  grammar_note: z.string().trim().max(600).optional().nullable(),
  phonetic_hint: z.string().trim().max(200).optional().nullable(),
  conflict_group_id: z.string().trim().max(80).optional().nullable(),
  target_takes: z.coerce.number().int().min(1).max(50).default(1),
  is_active: z.boolean().optional().default(true),
});

export function generateAnonCode(): string {
  const bytes = new Uint16Array(1);
  crypto.getRandomValues(bytes);
  const num = 100 + (bytes[0]! % 9000);
  return `VOZ-${num}`;
}

export function generateInviteToken(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let body = "";
  for (let i = 0; i < bytes.length; i++) {
    body += alphabet[bytes[i]! % alphabet.length];
  }
  return `tkn_${body}`;
}
