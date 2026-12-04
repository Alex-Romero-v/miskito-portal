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
} from "drizzle-orm/pg-core";

export const admins = pgTable("admins", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  totpSecretEnc: text("totp_secret_enc"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const inviteLinks = pgTable("invite_links", {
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
});

export const contributors = pgTable("contributors", {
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
});

export const prompts = pgTable("prompts", {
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
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    promptId: text("prompt_id").references(() => prompts.id, {
      onDelete: "set null",
    }),
    contributorId: uuid("contributor_id")
      .notNull()
      .references(() => contributors.id),
    sourceType: text("source_type").notNull(),
    textEs: text("text_es").notNull(),
    textMi: text("text_mi").notNull(),
    rawMiKey: text("raw_mi_key"),
    rawMiMime: text("raw_mi_mime"),
    rawMiBytes: integer("raw_mi_bytes"),
    rawMiMs: integer("raw_mi_ms"),
    status: text("status").notNull().default("pending"),
    anonEngine: text("anon_engine"),
    reviewNotes: text("review_notes"),
    reviewedBy: uuid("reviewed_by").references(() => admins.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    rawPurgedAt: timestamp("raw_purged_at", { withTimezone: true }),
    clientUuid: uuid("client_uuid").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_recordings_status").on(table.status),
    index("idx_recordings_prompt").on(table.promptId),
    index("idx_recordings_purge").on(table.status, table.rawPurgedAt),
  ]
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(1),
});

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  adminId: uuid("admin_id").references(() => admins.id),
  action: text("action").notNull(),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
