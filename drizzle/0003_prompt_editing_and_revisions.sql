-- Migración 0003 (aditiva y segura): historial de cambios de texto en frases
-- y trazabilidad de versión de texto en grabaciones para la exportación.

-- 1. Columnas aditivas en prompts (los registros existentes quedan en versión 1)
ALTER TABLE prompts ADD COLUMN IF NOT EXISTS text_version INT NOT NULL DEFAULT 1;
ALTER TABLE prompts ADD COLUMN IF NOT EXISTS previous_text_mi TEXT;
ALTER TABLE prompts ADD COLUMN IF NOT EXISTS previous_text_es TEXT;
ALTER TABLE prompts ADD COLUMN IF NOT EXISTS text_updated_at TIMESTAMPTZ;

ALTER TABLE prompts DROP CONSTRAINT IF EXISTS chk_prompts_text_version;
ALTER TABLE prompts
  ADD CONSTRAINT chk_prompts_text_version
  CHECK (text_version >= 1);

-- 2. Tabla de revisiones de texto de frases (auditoría completa de cambios)
CREATE TABLE IF NOT EXISTS prompt_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_id TEXT NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
  version INT NOT NULL CHECK (version >= 1),
  previous_text_mi TEXT NOT NULL,
  previous_text_es TEXT NOT NULL,
  new_text_mi TEXT NOT NULL,
  new_text_es TEXT NOT NULL,
  changed_by UUID REFERENCES admins(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prompt_revisions_prompt
  ON prompt_revisions(prompt_id, changed_at DESC);

-- 3. Columna aditiva en recordings para identificar la versión de texto grabada
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS prompt_text_version INT;
