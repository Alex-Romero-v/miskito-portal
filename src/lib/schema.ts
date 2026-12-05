import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  bigserial,
  jsonb,
  index,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const RECORDING_STATUSES = [
  "uploading",
  "received",
  "verified",
  "approved",
  "anonymized",
  "rejected",
] as const;

export type RecordingStatus = (typeof RECORDING_STATUSES)[number];

export const STORAGE_PROVIDERS = ["r2", "vercel_blob"] as const;
export type StorageProvider = (typeof STORAGE_PROVIDERS)[number];

export interface DeviceInfo {
  platform?: string;
  ua_short?: string;
  memory_gb?: number | null;
  connection?: string | null;
  recorder_mode?: "mediarecorder" | "wav_fallback" | "file_upload";
  screen?: string;
}

export const admins = pgTable("admins", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  totpSecretEnc: text("totp_secret_enc"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const inviteLinks = pgTable(
  "invite_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    token: text("token").notNull().unique(),
    label: text("label").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    maxContributors: integer("max_contributors"),
    maxRecordings: integer("max_recordings"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "chk_invite_links_limits",
      sql`(${table.maxContributors} IS NULL OR ${table.maxContributors} > 0) AND (${table.maxRecordings} IS NULL OR ${table.maxRecordings} > 0)`
    ),
  ]
);

export const contributors = pgTable(
  "contributors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inviteLinkId: uuid("invite_link_id").references(() => inviteLinks.id),
    anonCode: text("anon_code").notNull().unique(),
    alias: text("alias"),
    dialectRegion: text("dialect_region"),
    voiceGender: text("voice_gender"),
    consentGiven: boolean("consent_given").notNull().default(false),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_contributors_invite_link").on(table.inviteLinkId)]
);

export const prompts = pgTable(
  "prompts",
  {
    id: text("id").primaryKey(),
    unitId: text("unit_id").notNull(),
    orderIndex: integer("order_index").notNull().default(0),
    textEs: text("text_es").notNull(),
    textMi: text("text_mi").notNull(),
    literalGloss: text("literal_gloss"),
    grammarNote: text("grammar_note"),
    phoneticHint: text("phonetic_hint"),
    conflictGroupId: text("conflict_group_id"),
    targetTakes: integer("target_takes").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
    textVersion: integer("text_version").notNull().default(1),
    previousTextMi: text("previous_text_mi"),
    previousTextEs: text("previous_text_es"),
    textUpdatedAt: timestamp("text_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("chk_prompts_target_takes", sql`${table.targetTakes} > 0`),
    check("chk_prompts_text_version", sql`${table.textVersion} >= 1`),
  ]
);

export const promptRevisions = pgTable(
  "prompt_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    promptId: text("prompt_id")
      .notNull()
      .references(() => prompts.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    previousTextMi: text("previous_text_mi").notNull(),
    previousTextEs: text("previous_text_es").notNull(),
    newTextMi: text("new_text_mi").notNull(),
    newTextEs: text("new_text_es").notNull(),
    changedBy: uuid("changed_by").references(() => admins.id, {
      onDelete: "set null",
    }),
    changedAt: timestamp("changed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_prompt_revisions_prompt").on(table.promptId, table.changedAt),
  ]
);

export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    promptId: text("prompt_id").references(() => prompts.id, {
      onDelete: "set null",
    }),
    promptTextVersion: integer("prompt_text_version"),
    contributorId: uuid("contributor_id")
      .notNull()
      .references(() => contributors.id),
    sourceType: text("source_type").notNull(),
    textEs: text("text_es").notNull(),
    textMi: text("text_mi").notNull(),
    rawMiKey: text("raw_mi_key"),
    rawMiUrl: text("raw_mi_url"),
    rawMiMime: text("raw_mi_mime"),
    rawMiBytes: integer("raw_mi_bytes"),
    rawMiMs: integer("raw_mi_ms"),
    rawMiSha256: text("raw_mi_sha256"),
    sha256Verified: boolean("sha256_verified").notNull().default(false),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    storageProvider: text("storage_provider").notNull().default("r2"),
    deviceInfo: jsonb("device_info").$type<DeviceInfo | null>(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }),
    status: text("status").notNull().default("uploading"),
    anonEngine: text("anon_engine"),
    reviewNotes: text("review_notes"),
    reviewedBy: uuid("reviewed_by").references(() => admins.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by").references(() => admins.id, {
      onDelete: "set null",
    }),
    rawPurgedAt: timestamp("raw_purged_at", { withTimezone: true }),
    clientUuid: uuid("client_uuid").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_recordings_status").on(table.status),
    index("idx_recordings_status_deleted").on(table.status, table.deletedAt),
    index("idx_recordings_prompt").on(table.promptId),
    index("idx_recordings_purge").on(table.status, table.rawPurgedAt),
    index("idx_recordings_contributor_created").on(
      table.contributorId,
      table.createdAt
    ),
    index("idx_recordings_created_desc").on(table.createdAt),
    check(
      "chk_recordings_status",
      sql`${table.status} IN ('uploading', 'received', 'verified', 'approved', 'anonymized', 'rejected')`
    ),
    check(
      "chk_recordings_storage_provider",
      sql`${table.storageProvider} IN ('r2', 'vercel_blob')`
    ),
    check(
      "chk_recordings_bytes",
      sql`${table.rawMiBytes} IS NULL OR (${table.rawMiBytes} > 0 AND ${table.rawMiBytes} <= 1048576)`
    ),
    check(
      "chk_recordings_ms",
      sql`${table.rawMiMs} IS NULL OR (${table.rawMiMs} >= 100 AND ${table.rawMiMs} <= 20000)`
    ),
  ]
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(1),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    adminId: uuid("admin_id").references(() => admins.id),
    action: text("action").notNull(),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_audit_log_created").on(table.createdAt)]
);
