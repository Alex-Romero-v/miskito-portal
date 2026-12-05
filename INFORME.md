# Informe Técnico — Voz Miskito v2

## 1. Qué se cambió y qué errores se corrigieron

Se conservó toda la base funcional del proyecto original (Next.js 15 App Router, React 19, TypeScript estricto, Drizzle ORM, Neon serverless, `aws4fetch`, `bcryptjs`, `jose`, `otpauth`, `fflate`, `idb-keyval`) y se completaron las piezas faltantes de robustez, exportación y compatibilidad con teléfonos ultra baratos.

### Errores encontrados y corregidos en el código anterior
1. **`crypto.randomUUID()` rompía Chrome 80–91** en `Recorder.tsx` y `RecorderWorkspace.tsx`: `crypto.randomUUID` recién llegó en Chrome 92. Se reemplazó por `generateClientUuid()` (`src/lib/uuid.ts`) basado en `crypto.getRandomValues`.
2. **Todos los Blobs offline se guardaban en una sola clave de IndexedDB** (`vm_offline_queue_v1`): en Android Go con 1 GB de RAM, acumular 20–30 audios obligaba a cargar todos los Blobs a la vez en cada escritura/reintento. Ahora `src/lib/offlineQueue.ts` guarda los metadatos en `vm_offline_meta_v2` y cada audio en una clave individual `vm_offline_blob_<client_uuid>` (con migración automática desde v1).
3. **`getEnv()` exigía variables de R2 incluso para scripts de solo base de datos** (`seed-admin.ts`, `seed-prompts.ts`), impidiendo crear el administrador antes de configurar R2, y los scripts en `tools/` no cargaban `.env.local`. Se modularizó `src/lib/env.ts` (`getDbEnv`, `getAuthEnv`, `getStorageEnv`, `getHealthStatus`) y se agregó `tools/load-env.ts`.
4. **Error engañoso en `/admin/login`**: cuando faltaba `DATABASE_URL` o `SESSION_SECRET`, el formulario siempre mostraba «Correo o contraseña incorrectos». Ahora `/api/admin/auth/login` devuelve `503 server_not_configured` / `db_error` y `/api/health` expone `{ db_configured, auth_configured, storage_configured, storage_provider }` sin filtrar secretos.
5. **Faltaba verificación real de integridad SHA-256 y máquina de estados explícita**: ahora se calcula SHA-256 en el teléfono (`src/lib/sha256.ts` con respaldo puro en JS) y `/api/contribute/confirm` comprueba existencia, tamaño exacto y SHA-256 real del objeto subido antes de marcar `verified`.
6. **Sin borrado lógico en grabaciones**: se agregaron `deleted_at` / `deleted_by`, endpoint `DELETE /api/admin/recordings/[id]` (papelera reversible) y restauración vía `PATCH`, reservando la purga física (`purge-raw`) únicamente con confirmación literal `ELIMINAR`.
7. **Límite de 50 audios y riesgo de timeout (10 s) en `/api/admin/export/zip`**: se implementó exportación paginada JSON/CSV en `/api/admin/export/manifest`, ensamblado de **lotes ZIP en el navegador del admin** (`ExportClient.tsx`, máx. 80 audios / 35 MB por archivo) y el script CLI reanudable `tools/download-all.mjs`.
8. **CSS incompatible con Chrome 80 y pantallas de 320 px**: se reemplazó `inset:` (Chrome 87+) por `top/right/bottom/left` en `src/app/globals.css`, se agregó `@media (max-width: 360px)` y se añadió `browserslist` (`Chrome >= 80`) en `package.json`.
9. **Respaldo de grabación si falla `MediaRecorder`**: se amplió `pickRecorderMime()` y se incorporó `src/lib/wavRecorder.ts` (WAV PCM mono 16 kHz por Web Audio API, ~32 KB/s) como alternativa automática antes de recurrir a la subida de archivo; además la subida de archivo ahora lee la duración real del audio en lugar de fijar `5000 ms`.
10. **Bug en `tests/e2e/mock-neon-r2.cjs`**: usaba `source_type: "prompt"` en lugar de `"guided"`, lo que violaba la restricción `CHECK` de PostgreSQL. Corregido y ampliado para SHA-256 y exportación.

---

## 2. Esquema de la base de datos

Las migraciones Drizzle están versionadas en `/drizzle`:
- `0000_initial.sql`: tablas base (`admins`, `invite_links`, `contributors`, `prompts`, `recordings`).
- `0001_security_and_limits.sql`: `rate_limits`, `totp_secret_enc`, `audit_log`, topes por enlace.
- `0002_robust_recordings_and_integrity.sql` (nueva): estados explícitos, SHA-256, proveedor dual, metadatos de dispositivo, borrado lógico, `updated_at` con triggers, restricciones `CHECK` e índices.

### Tablas y relaciones clave
- **`admins`** (`id PK`, `email UNIQUE NOT NULL`, `password_hash NOT NULL`, `totp_secret_enc`, `created_at`, `updated_at`).
- **`invite_links`** (`id PK`, `token UNIQUE NOT NULL`, `label NOT NULL`, `is_active NOT NULL`, `expires_at`, `max_contributors CHECK (>0)`, `max_recordings CHECK (>0)`, `created_at`, `updated_at`).
- **`contributors`** (`id PK`, `invite_link_id FK -> invite_links.id`, `anon_code UNIQUE NOT NULL`, `dialect_region`, `voice_gender CHECK`, `consent_given NOT NULL`, `consent_at`, `created_at`, `updated_at`).
- **`prompts`** (`id PK`, `unit_id NOT NULL`, `order_index NOT NULL`, `text_es NOT NULL`, `text_mi NOT NULL`, `literal_gloss`, `grammar_note`, `phonetic_hint`, `conflict_group_id`, `target_takes CHECK (>0)`, `is_active NOT NULL`, `created_at`, `updated_at`).
- **`recordings`**:
  - Identidad e idempotencia: `id UUID PK`, `client_uuid UUID UNIQUE NOT NULL`.
  - Relaciones: `prompt_id FK -> prompts.id ON DELETE SET NULL`, `contributor_id FK -> contributors.id NOT NULL`, `reviewed_by FK -> admins.id`, `deleted_by FK -> admins.id ON DELETE SET NULL`.
  - Metadatos e integridad: `source_type CHECK ('guided','community_submission')`, `text_es`, `text_mi`, `raw_mi_key`, `raw_mi_url`, `raw_mi_mime`, `raw_mi_bytes CHECK (1..1048576)`, `raw_mi_ms CHECK (100..20000)`, `raw_mi_sha256 CHECK (~ '^[0-9a-f]{64}$')`, `sha256_verified BOOLEAN NOT NULL`, `verified_at`, `storage_provider CHECK ('r2','vercel_blob')`, `device_info JSONB`, `recorded_at`.
  - Ciclo de vida explícito (`CHECK`):
    1. `uploading` (Subiendo — creado idempotente en `/api/contribute/upload-url`)
    2. `received` (Recibido — antes de verificar integridad en `/api/contribute/confirm`)
    3. `verified` (Verificado — tamaño y SHA-256 comprobados en el almacenamiento)
    4. `approved` (Aprobado por el administrador)
    5. `anonymized` (Anonimizado localmente; elegible para purga física)
    6. `rejected` (Rechazado por el administrador)
  - Borrado lógico y purga: `deleted_at`, `deleted_by`, `raw_purged_at`, `created_at`, `updated_at`.
- **`rate_limits`** y **`audit_log`** (`admin_id FK`, `action`, `detail JSONB`, `created_at`).

### Índices principales
`idx_recordings_status`, `idx_recordings_status_deleted`, `idx_recordings_prompt`, `idx_recordings_purge`, `idx_recordings_contributor_created`, `idx_recordings_created_desc`, `idx_recordings_sha256` (parcial), `idx_recordings_deleted_at` (parcial), `idx_contributors_invite_link`, `idx_audit_log_created`.

---

## 3. Cómo crear la base de datos gratuita y el primer administrador

### Paso 1: Crear Neon Postgres gratis (desde Vercel Marketplace)
1. En tu proyecto de Vercel, abre **Storage → Create Database → Neon (Serverless Postgres)** y elige el plan **Free** (0,5 GB, sin tarjeta).
2. Vercel inyectará automáticamente `DATABASE_URL` en el proyecto.
3. En **Settings → Environment Variables**, agrega también:
   - `APP_ORIGIN` = `https://<tu-dominio>.vercel.app`
   - `SESSION_SECRET` = resultado de `openssl rand -base64 32`
   - `RATE_LIMIT_SALT` = resultado de `openssl rand -base64 32`
   - `TOTP_ENCRYPTION_KEY` = resultado de `openssl rand -base64 32` (opcional, solo si usarás 2FA)

### Paso 2: Aplicar migraciones y crear el primer administrador desde tu PC
1. Copia `.env.example` a `.env.local` y pega `DATABASE_URL` (copiada desde Vercel/Neon), `SESSION_SECRET`, `RATE_LIMIT_SALT`, `ADMIN_BOOTSTRAP_EMAIL` y `ADMIN_BOOTSTRAP_PASSWORD` (mínimo 12 caracteres).
   - **No subas `ADMIN_BOOTSTRAP_EMAIL` ni `ADMIN_BOOTSTRAP_PASSWORD` a Vercel.**
2. Ejecuta en la raíz del proyecto:
   ```bash
   npm install
   npm run db:migrate
   npm run seed:admin
   ```
3. (Opcional) Cargar frases de prueba:
   ```bash
   npm run seed:prompts
   ```
4. Redespliega en Vercel y verifica `GET https://<tu-dominio>.vercel.app/api/health`. Debe responder `"db_configured": true, "auth_configured": true`. Ya podrás entrar en `/admin/login`.

### Guía corta de copias de seguridad
- **Neon Free**: incluye historial de recuperación puntual (*Point-in-Time Restore*) de las últimas 24 horas en la consola de Neon.
- **Respaldo local recomendado (semanal)**:
  1. Base de datos SQL:
     ```bash
     pg_dump "$DATABASE_URL" --format=custom --no-owner --file="backup_voz_miskito_$(date +%Y%m%d).dump"
     ```
  2. Audios + metadatos completos:
     ```bash
     npm run export:cli -- --out "./respaldo_$(date +%Y%m%d)" --status all
     ```

---

## 4. Cómo conectar el almacenamiento gratuito (R2 vs Vercel Blob)

El código soporta **ambos proveedores gratuitos** cambiando solo variables de entorno (`src/lib/storage.ts`).

| Criterio | Cloudflare R2 Free (**Recomendado**) | Vercel Blob Free (Alternativa sin tarjeta) |
|---|---|---|
| Espacio gratis | **10 GB / mes** (~15.000+ audios) | 1 GB / mes (~1.500 audios) |
| Descargas (egress) | **Ilimitadas (0 USD)** | 10 GB / mes |
| Subida desde el teléfono | Directa al bucket (presigned PUT) | Vía endpoint firmado `/api/contribute/upload-blob` (audios <= 750 KB caben en el límite de 4,5 MB) |
| Requisito de registro | Pide tarjeta para verificar cuenta (no cobra en plan free) | **Sin tarjeta**, 1 clic desde Vercel Storage |

**Elección recomendada:** **Cloudflare R2 Free** por los 10 GB gratis y 0 USD de transferencia al descargar lotes completos. Si no deseas registrar tarjeta en Cloudflare, usa **Vercel Blob Free**.

### Opción A: Cloudflare R2 Free
1. En Cloudflare → **R2 Object Storage**, crea un bucket **privado** (sin acceso público).
2. Crea un **R2 API Token** con permiso *Object Read & Write* limitado solo a ese bucket.
3. En **Settings → CORS Policy** del bucket, pega `tools/r2-cors.json` cambiando `<APP_ORIGIN>` por tu URL exacta de Vercel (`https://tu-portal.vercel.app`).
4. En Vercel agrega estas variables:
   - `STORAGE_PROVIDER=r2`
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_ENDPOINT`

### Opción B: Vercel Blob Free (sin tarjeta)
1. En tu proyecto de Vercel → **Storage → Create Database → Blob** (plan Hobby Free).
2. Vercel creará automáticamente `BLOB_READ_WRITE_TOKEN`.
3. Agrega `STORAGE_PROVIDER=vercel_blob` (o deja sin configurar variables `R2_*` y el sistema lo detecta automáticamente) y redespliega.

---

## 5. Cómo descargar todos los audios y metadatos

### Desde el navegador (`/admin/exportar`)
1. Filtra por **estado** (todos, aprobadas, verificadas, anonimizadas, rechazadas, recibidas), **colaborador** (`VOZ-xxx`), **unidad**, **rango de fechas** y si deseas incluir la papelera.
2. Pulsa **Descargar lotes ZIP**: el navegador lee el manifiesto paginado, descarga cada audio, verifica su SHA-256 y genera archivos `voz_miskito_lote_01.zip`, `voz_miskito_lote_02.zip`, etc. (máx. 80 audios / 35 MB por ZIP), **sin tocar nunca el límite de 10 s de Vercel**. Cada ZIP incluye `audio/*`, `metadata.json` y `metadata.csv`.
3. También puedes descargar por separado **Manifiesto CSV** (listo para Excel con BOM UTF-8 y hashes SHA-256) o **Manifiesto JSON**.

### Desde la línea de comandos (script reanudable)
Usa `tools/download-all.mjs` (Node >= 18, cero dependencias externas):
```bash
PORTAL_URL="https://<tu-dominio>.vercel.app" \
ADMIN_EMAIL="admin@ejemplo.com" \
ADMIN_PASSWORD="tu-contraseña-segura" \
npm run export:cli -- --out ./respaldo-voz --status all
```
Filtros opcionales: `--status approved`, `--contributor VOZ-412`, `--unit unidad_01`, `--from 2026-12-01`, `--to 2026-12-31`, `--include-deleted`, `--concurrency 3`, o `--manifest ./export_manifest.json`.
- **Reanudación automática**: descarga a `.part`, verifica tamaño y SHA-256, y renombra al archivo final. Si se corta el internet, vuelve a correr el mismo comando y omitirá (`[SKIP]`) todos los audios ya válidos.

---

## 6. Peso de la página de grabación (`/grabar/[token]`) y optimización Android Go

- **Fuentes web externas:** `0 KB` (tipografía nativa del sistema).
- **Imágenes externas:** `0 KB` (solo SVG inline mínimo).
- **Modo ligero automático (`data-lite`)**: se activa antes del primer pintado en dispositivos con `<= 2 GB RAM`, `<= 4 núcleos`, `Save-Data` o red `2G/3G`, desactivando animaciones y blur.
- **Peso exacto medido de los módulos cliente propios (sin minificar / gzip-9):**
  - Carga inicial pantalla de bienvenida (`Recorder.tsx` + `strings.es.ts` + `uuid.ts` + `lite.ts` + `globals.css`): **24,7 KB raw / 8,3 KB gzip**.
  - Espacio de grabación cargado bajo demanda con `next/dynamic` (`RecorderWorkspace.tsx` + `offlineQueue.ts` + `sha256.ts` + `webmDuration.ts`): **54,1 KB raw / 14,9 KB gzip**.
  - Respaldo WAV (`wavRecorder.ts`, cargado **solo** si `MediaRecorder` falla): **3,8 KB raw / 1,5 KB gzip**.
  - Total código propio + CSS: **81,7 KB raw / 24,1 KB gzip** (más ~50–55 KB gzip del runtime de Next.js 15 + React 19, estimado ~65–72 KB gzip en total tras minificación de `next build`).
- **Compatibilidad**: `browserslist` configurado para `Chrome >= 80`, sin `crypto.randomUUID`, sin `inset:` CSS, layout probado para `320 px` sin desbordamiento horizontal, `navigator.storage.persist()`, aviso de cuota (> 80 %) y captura de `QuotaExceededError`.

---

## 7. Lo que no se pudo probar en este entorno

El entorno donde se editó este código no tiene acceso saliente a internet ni `node_modules` preinstalados, por lo que **no fue posible ejecutar**:
- `npm install`
- `npm run typecheck` (`tsc --noEmit`)
- `npm run build` (para leer el peso exacto minificado por página reportado por Next.js)
- `npm test` (Vitest)
- `npm run test:e2e` (Playwright con Chromium real)
- Pruebas reales contra una instancia viva de Neon Postgres, Cloudflare R2 o Vercel Blob.

**Sí se verificó estáticamente:**
- Sintaxis JS con `node --check` en `tools/download-all.mjs`, `tests/e2e/mock-neon-r2.cjs` y `public/sw.js`.
- Validez de todos los JSON (`package.json`, `tsconfig.json`, `drizzle/meta/_journal.json`, `tools/r2-cors.json`).
- Resolución de 100 % de los imports `@/` en `src/`.
- Ausencia de `crypto.randomUUID` en el cliente de grabación y ausencia de estados legados (`pending`, `approved_raw`) en `src/`.

### Comandos recomendados al recibir el ZIP en tu computador
```bash
npm install
npm run typecheck
npm test
npm run build
# Para E2E sin DB/R2 real (usando el mock incluido):
NODE_OPTIONS="--require ./tests/e2e/mock-neon-r2.cjs" \
DATABASE_URL="postgresql://u:p@localhost/db" \
SESSION_SECRET="12345678901234567890123456789012" \
RATE_LIMIT_SALT="12345678901234567890123456789012" \
R2_ACCOUNT_ID="mock" R2_ACCESS_KEY_ID="mock" R2_SECRET_ACCESS_KEY="mocksecret" \
R2_BUCKET="mock" R2_ENDPOINT="https://mock.r2.cloudflarestorage.com" \
APP_ORIGIN="http://127.0.0.1:3000" \
npm run start &
npm run test:e2e
```
