CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  count INT NOT NULL DEFAULT 1
);

ALTER TABLE admins ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT;

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  admin_id UUID REFERENCES admins(id),
  action TEXT NOT NULL,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE invite_links ADD COLUMN IF NOT EXISTS max_contributors INT;
ALTER TABLE invite_links ADD COLUMN IF NOT EXISTS max_recordings INT;
