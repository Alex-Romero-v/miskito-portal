-- Migración 0002: Base de datos robusta, estados explícitos, verificación SHA-256,
-- soporte dual R2 / Vercel Blob, metadatos de dispositivo y borrado lógico.

-- 1. Función de trigger para updated_at
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. Timestamps updated_at en tablas principales
ALTER TABLE admins ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE invite_links ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE contributors ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE prompts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- 3. Nuevas columnas en recordings para integridad, proveedor, dispositivo y borrado lógico
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS raw_mi_sha256 TEXT;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS sha256_verified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'r2';
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS raw_mi_url TEXT;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS device_info JSONB;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS recorded_at TIMESTAMPTZ;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES admins(id) ON DELETE SET NULL;

-- 4. Migrar estados anteriores a los nuevos estados explícitos
-- (pending -> verified, approved_raw -> approved)
DO $$
DECLARE
  con_name TEXT;
BEGIN
  FOR con_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'recordings'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE recordings DROP CONSTRAINT %I', con_name);
  END LOOP;
END $$;

UPDATE recordings SET status = 'verified' WHERE status = 'pending';
UPDATE recordings SET status = 'approved' WHERE status = 'approved_raw';

ALTER TABLE recordings ALTER COLUMN status SET DEFAULT 'uploading';

ALTER TABLE recordings
  ADD CONSTRAINT chk_recordings_status
  CHECK (status IN ('uploading', 'received', 'verified', 'approved', 'anonymized', 'rejected'));

-- 5. Restricciones CHECK adicionales de integridad
ALTER TABLE recordings DROP CONSTRAINT IF EXISTS chk_recordings_sha256;
ALTER TABLE recordings
  ADD CONSTRAINT chk_recordings_sha256
  CHECK (raw_mi_sha256 IS NULL OR raw_mi_sha256 ~ '^[0-9a-f]{64}$');

ALTER TABLE recordings DROP CONSTRAINT IF EXISTS chk_recordings_storage_provider;
ALTER TABLE recordings
  ADD CONSTRAINT chk_recordings_storage_provider
  CHECK (storage_provider IN ('r2', 'vercel_blob'));

ALTER TABLE recordings DROP CONSTRAINT IF EXISTS chk_recordings_bytes;
ALTER TABLE recordings
  ADD CONSTRAINT chk_recordings_bytes
  CHECK (raw_mi_bytes IS NULL OR (raw_mi_bytes > 0 AND raw_mi_bytes <= 1048576));

ALTER TABLE recordings DROP CONSTRAINT IF EXISTS chk_recordings_ms;
ALTER TABLE recordings
  ADD CONSTRAINT chk_recordings_ms
  CHECK (raw_mi_ms IS NULL OR (raw_mi_ms >= 100 AND raw_mi_ms <= 20000));

ALTER TABLE prompts DROP CONSTRAINT IF EXISTS chk_prompts_target_takes;
ALTER TABLE prompts
  ADD CONSTRAINT chk_prompts_target_takes
  CHECK (target_takes > 0);

ALTER TABLE invite_links DROP CONSTRAINT IF EXISTS chk_invite_links_limits;
ALTER TABLE invite_links
  ADD CONSTRAINT chk_invite_links_limits
  CHECK (
    (max_contributors IS NULL OR max_contributors > 0)
    AND (max_recordings IS NULL OR max_recordings > 0)
  );

-- 6. Triggers updated_at
DROP TRIGGER IF EXISTS trg_admins_updated_at ON admins;
CREATE TRIGGER trg_admins_updated_at BEFORE UPDATE ON admins
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_invite_links_updated_at ON invite_links;
CREATE TRIGGER trg_invite_links_updated_at BEFORE UPDATE ON invite_links
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_contributors_updated_at ON contributors;
CREATE TRIGGER trg_contributors_updated_at BEFORE UPDATE ON contributors
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_prompts_updated_at ON prompts;
CREATE TRIGGER trg_prompts_updated_at BEFORE UPDATE ON prompts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_recordings_updated_at ON recordings;
CREATE TRIGGER trg_recordings_updated_at BEFORE UPDATE ON recordings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 7. Índices de rendimiento y auditoría
CREATE INDEX IF NOT EXISTS idx_recordings_status_deleted ON recordings(status, deleted_at);
CREATE INDEX IF NOT EXISTS idx_recordings_contributor_created ON recordings(contributor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recordings_created_desc ON recordings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recordings_sha256 ON recordings(raw_mi_sha256) WHERE raw_mi_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recordings_deleted_at ON recordings(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contributors_invite_link ON contributors(invite_link_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC);
