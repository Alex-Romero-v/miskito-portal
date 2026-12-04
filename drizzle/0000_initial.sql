CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invite_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contributors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_link_id UUID REFERENCES invite_links(id),
  anon_code TEXT UNIQUE NOT NULL,
  alias TEXT,
  dialect_region TEXT,
  voice_gender TEXT CHECK (voice_gender IN ('M','F','other')),
  consent_given BOOLEAN NOT NULL DEFAULT false,
  consent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prompts (
  id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL,
  order_index INT NOT NULL DEFAULT 0,
  text_es TEXT NOT NULL,
  text_mi TEXT NOT NULL,
  literal_gloss TEXT,
  grammar_note TEXT,
  phonetic_hint TEXT,
  conflict_group_id TEXT,
  target_takes INT NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recordings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_id TEXT REFERENCES prompts(id) ON DELETE SET NULL,
  contributor_id UUID NOT NULL REFERENCES contributors(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('guided','community_submission')),
  text_es TEXT NOT NULL,
  text_mi TEXT NOT NULL,
  raw_mi_key TEXT,
  raw_mi_mime TEXT,
  raw_mi_bytes INT,
  raw_mi_ms INT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved_raw','anonymized','rejected')),
  anon_engine TEXT CHECK (anon_engine IN ('seed_vc_v1_xlsr','rvc_v2_local')),
  review_notes TEXT,
  reviewed_by UUID REFERENCES admins(id),
  reviewed_at TIMESTAMPTZ,
  raw_purged_at TIMESTAMPTZ,
  client_uuid UUID UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recordings_status ON recordings(status);
CREATE INDEX IF NOT EXISTS idx_recordings_prompt ON recordings(prompt_id);
CREATE INDEX IF NOT EXISTS idx_recordings_purge ON recordings(status, raw_purged_at);
