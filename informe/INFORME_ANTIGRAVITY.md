# Informe de compilación, pruebas y auditoría — `collector-web` (Portal Voz Miskito)

Fecha: 2026-12-04  
Directorio de trabajo: `/workspace/proyecto-miskito/collector-web`

---

## 1. Resumen por pasos

| Paso | Resultado | Detalle |
| --- | --- | --- |
| 1. `npm install`, `git init`, `.env.local` | **Completado** | Repositorio Git inicializado (`3d9a754`). `.env.local` creado desde `.env.example` con valores ficticios de prueba (ignorado por `.gitignore`). `npm install` instaló 390 paquetes. |
| 2. `typecheck`, `lint`, `build` | **En verde** | `tsc --noEmit`, `next lint` y `next build` pasan sin errores tras corregir 6 errores de TypeScript (`noUncheckedIndexedAccess`) y añadir `.eslintrc.json`. |
| 3. `npm test` (Vitest) | **En verde** | 5 archivos de prueba, 10 tests unitarios aprobados (`auth`, `offlineQueue`, `rateLimit`, `validate`, `webmDuration`) en 1.16 s. |
| 4. Pruebas E2E (Playwright) | **En verde (con mock local)** | Chromium instalado (`npx playwright install chromium`). Las 4 pruebas de `tests/e2e/portal.spec.ts` pasaron en 1.0 s contra `next start` usando `tests/e2e/mock-neon-r2.cjs` para simular Neon HTTP SQL y R2. |
| 5. Tamaños gzip y animaciones | **Medido** | CSS cumple con holgura (`3.17 KB` gzip < `10 KB`). JS supera el tope de `70 KB` por el runtime base de Next.js 15 + React 19 (`108.8 KB` en `/grabar/[token]` y `104.8 KB` en `/admin`). Animaciones usan solo `transform` y `opacity`, con soporte completo de `prefers-reduced-motion`. |
| 6. Seguridad básica | **Verificado** | Middleware + `getAdminSession()` protegen `/admin/*` y `/api/admin/*`. No se almacena IP ni `user-agent` (la IP solo se hashea con HMAC-SHA256 en `rate_limits`). La purga exige `ELIMINAR` en UI y API (Zod). El límite de envíos está activo en `register` y `upload-url`. |
| 7. Capturas móviles (`360x740`) | **Completado** | 9 capturas generadas en `informe/capturas/` cubriendo flujo de colaborador y panel de administrador. |

---

## 2. Errores encontrados, correcciones y commits

1. **`3d9a754` — `chore: initial commit from generated project`**  
   Commit inicial del código generado antes de compilar o modificar archivos.

2. **`a165a7e` — `fix: resolve Drizzle tuple typecheck errors and configure ESLint`**  
   - **Error de `tsc --noEmit` y `next build` (TS2339):** Con `noUncheckedIndexedAccess: true` en `tsconfig.json`, desestructurar directamente `const [{ value }] = await db.select(...)` producía `Property 'value' does not exist on type '{ value: number; } | undefined'` en:
     - `src/app/admin/page.tsx` (líneas 18–21)
     - `src/app/api/contribute/register/route.ts` (línea 69)
     - `src/app/api/contribute/upload-url/route.ts` (línea 97)
     **Corrección:** Acceso seguro por índice con valor por defecto (`rows[0]?.value ?? 0`).
   - **Configuración de ESLint (`npm run lint`):** `next lint` se bloqueaba en modo interactivo al no existir configuración previa de ESLint.
     **Corrección:** Se añadió `.eslintrc.json` con `{"extends": ["next/core-web-vitals", "next/typescript"]}`.
   - **Warning de ESLint:** Se eliminó el import no utilizado `redirect` en `src/app/admin/layout.tsx`.

3. **Mock de pruebas E2E (`tests/e2e/mock-neon-r2.cjs`) y capturas (`informe/capturas/`)**  
   - Al no haber una base de datos Neon ni Postgres local en ejecución, se añadió `tests/e2e/mock-neon-r2.cjs` (cargado únicamente mediante `NODE_OPTIONS` durante pruebas locales, sin modificar el código de producción en `src/`) para responder al protocolo HTTP SQL de `@neondatabase/serverless` y a las peticiones a R2.

---

## 3. Tamaños medidos (gzip) y auditoría de animaciones

Medición realizada sobre la compilación de producción (`next start`) interceptando las respuestas de `/_next/static/` en Chromium:

| Ruta | JS raw | JS gzip | Tope JS | CSS raw | CSS gzip | Tope CSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `/grabar/tkn_DEMO_VALIDO` | 375,861 B | **111,362 B (~108.8 KB)** | 70 KB | 11,023 B | **3,251 B (~3.17 KB)** | 10 KB |
| `/admin` | 361,610 B | **107,364 B (~104.8 KB)** | 70 KB | 11,023 B | **3,251 B (~3.17 KB)** | 10 KB |

Desglose reportado por `next build`:
- `First Load JS shared by all`: **103 kB** (`chunks/255-...js`: 46.6 kB, `chunks/4bd1b696-...js`: 54.2 kB, otros: 1.92 kB).
- JS específico de ruta: `/grabar/[token]` = **8.36 kB**; `/admin` = **162 B**.
- El exceso respecto al tope de 70 KB proviene íntegramente del runtime compartido de Next.js 15 + React 19 (103 kB), no de dependencias pesadas de la aplicación.

### Animaciones y `prefers-reduced-motion`
- `src/app/globals.css`:
  - Botones: `transition: opacity var(--dur-fast) ease;`
  - Pulso de grabación (`@keyframes rec-pulse`): solo `transform: scale(...)` y `opacity`.
  - Entrada `.reveal.is-in`: solo `opacity` y `transform`.
  - Barra de progreso (`.progress-fill`) y medidor de audio (`.meter-bar`): `transform-origin` con escalado por `transform`.
- `prefers-reduced-motion: reduce`: desactiva `transition` y `animation` tanto en CSS (`@media (prefers-reduced-motion: reduce)`) como mediante el script temprano `LITE_MODE_INLINE_SCRIPT` en `src/lib/lite.ts` (`data-lite="1"`).

---

## 4. Auditoría de seguridad básica

- **Protección de `/admin` y `/api/admin/*`:**
  - `src/middleware.ts` exige cookie JWT válida (`vm_admin_session`, HS256) para `/admin/:path*` (redirige a `/admin/login`) y `/api/admin/:path*` (responde `401`), exceptuando `/admin/login`, `/api/admin/auth/login` y `/api/admin/auth/logout`.
  - Además, todas las páginas de servidor (`/admin`, `/admin/revisar`, `/admin/frases`, `/admin/enlaces`, `/admin/exportar`, `/admin/privacidad`) y todas las rutas API de administración invocan `getAdminSession()` como defensa en profundidad.
- **Privacidad (sin IP ni `user-agent`):**
  - `user-agent` no se lee ni se almacena en ningún archivo de `src/`.
  - `x-forwarded-for` y `x-real-ip` solo se leen en `extractClientIp()` (`src/lib/rateLimit.ts`) para calcular un hash HMAC-SHA256 con `RATE_LIMIT_SALT` y almacenar únicamente ese hash en `rate_limits.key`. Ninguna tabla en `src/lib/schema.ts` guarda IP ni `user-agent`.
- **Confirmación de purga («ELIMINAR»):**
  - `src/lib/validate.ts` (`purgeRawSchema`) exige `confirm: z.literal("ELIMINAR")`.
  - `src/app/admin/privacidad/PrivacyClient.tsx` mantiene el botón deshabilitado hasta que el texto introducido sea exactamente `ELIMINAR`.
  - `src/app/api/admin/recordings/purge-raw/route.ts` valida el cuerpo con `purgeRawSchema` y exige sesión de administrador.
- **Límite de envíos (`rateLimit`):**
  - `checkRateLimit` está integrado en `/api/contribute/register`, `/api/contribute/upload-url` y `/api/admin/auth/login`, y cubierto por pruebas unitarias en `tests/unit/rateLimit.test.ts`.

---

## 5. Capturas de pantalla (`360x740`)

Guardadas en `informe/capturas/`:
1. `01-bienvenida-consentimiento.png` — Bienvenida y consentimiento en `/grabar/tkn_DEMO_VALIDO`
2. `02-grabar.png` — Grabador activo tras aceptar consentimiento
3. `03-cola-sin-conexion.png` — Hoja de cola sin conexión con 1 grabación pendiente
4. `04-gracias.png` — Pantalla final de agradecimiento
5. `05-admin-login.png` — Inicio de sesión del administrador (`/admin/login`)
6. `06-admin-revisar.png` — Panel de revisión de grabaciones (`/admin/revisar`)
7. `07-admin-frases.png` — Gestión de frases (`/admin/frases`)
8. `08-admin-enlaces.png` — Gestión de enlaces de invitación (`/admin/enlaces`)
9. `09-admin-exportar.png` — Exportación de manifiesto y ZIP (`/admin/exportar`)

---

## 6. Lo que no se pudo probar y por qué

1. **Base de datos PostgreSQL / Neon real:** No había instancia local de Postgres ni conexión a Neon; las migraciones SQL (`drizzle/0000_initial.sql`, `drizzle/0001_security_and_limits.sql`), las restricciones reales de clave foránea/única y los scripts `seed:admin`, `seed:prompts` y `purge:dry-run` no se ejecutaron contra un motor real.
2. **Almacenamiento Cloudflare R2 real:** Las URLs prefirmadas (`PUT`), verificación `HEAD` en `/api/contribute/confirm`, reproducción (`/api/admin/recordings/[id]/play`), exportación ZIP (`/api/admin/export/zip`) y borrado físico en `purge-raw` se simularon con respuestas HTTP 200 en el mock; no se probó CORS ni firmas AWSv4 reales contra R2.
3. **2FA TOTP en login de administrador:** El mock de administrador se probó con `totp_secret_enc = null`; no se probó el flujo completo de verificación TOTP cifrado con `TOTP_ENCRYPTION_KEY`.
4. **Captura real de micrófono y Service Worker en producción HTTPS:** Playwright usó `--use-fake-device-for-media-stream` sobre `http://127.0.0.1:3000`; la compatibilidad real de `MediaRecorder` en iOS Safari / Android Chrome y el registro del Service Worker (`public/sw.js`) requieren pruebas en dispositivos físicos sobre HTTPS.

---

## 7. Riesgos para el despliegue real

1. **Presupuesto de JS (70 KB gzip):** El proyecto actual entrega ~105–109 KB gzip de JS en primera carga porque Next.js 15 + React 19 aportan 103 KB base. Si el límite de 70 KB es estricto para redes 2G/3G rurales, sería necesario evaluar Preact/Preact-compat o una página de grabación estática sin React/Next.js, ya que la optimización dentro de Next.js 15 difícilmente bajará de ~100 KB.
2. **CORS en Cloudflare R2:** La subida directa desde el navegador (`upload-url`) fallará en producción si no se aplica `tools/r2-cors.json` con el `APP_ORIGIN` exacto del dominio en Vercel.
3. **Secretos y rotación:** Asegurar que `SESSION_SECRET`, `RATE_LIMIT_SALT` y `TOTP_ENCRYPTION_KEY` sean valores aleatorios independientes de 32 bytes en base64 en Vercel, y que `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD` solo se usen localmente al ejecutar `npm run seed:admin`.
4. **Purga irreversible de audios:** `purge-raw` elimina permanentemente los audios originales en R2; conviene validar primero con `npm run purge:dry-run` sobre una copia o entorno de staging antes de usarlo en producción.

---

## 8. Encargo 2: Aligerar `/grabar/[token]`

### Objetivo y límite del runtime base
El objetivo era reducir el JS gzip de primera carga (First Load) de `/grabar/[token]` a `<= 70 KB` sin romper funcionalidad ni diseño.

En `next build`, el bloque `First Load JS shared by all` (runtime base de **Next.js 15.5.29 + React 19.0.0** presente incluso en `/_not-found` y `/manifest.webmanifest`) pesa por sí solo **103 kB** (`chunks/255-...js`: 46.6 kB + `chunks/4bd1b696-...js`: 54.2 kB + 2.03 kB otros). Por tanto, ningún código de aplicación dentro de Next.js 15 App Router puede bajar de ~103 KB gzip totales sin sustituir el framework. Se redujo el JS específico de la ruta al mínimo posible manteniendo intactos el diseño Apple y toda la funcionalidad.

### Cambios realizados (1 commit por cambio)
1. **`d826b65` — `perf(recorder): lazy-load idb-keyval, webmDuration, and offlineQueue`**
   - Se reemplazaron las importaciones estáticas de `idb-keyval`, `@/lib/webmDuration` y `@/lib/offlineQueue` en `src/app/grabar/[token]/Recorder.tsx` por `import()` dinámicos, cargándolos solo cuando se inicializa la caché, al detener una grabación o al gestionar la cola sin conexión.
   - JS específico de ruta en `next build`: `8.36 kB` → **`6.75 kB`** (`First Load JS`: `111 kB` → `110 kB`).
2. **`f7526c6` — `perf(recorder): split RecorderWorkspace via next/dynamic`**
   - Se dividió `Recorder.tsx` en una cáscara mínima de bienvenida y consentimiento, extrayendo el grabador (`MediaRecorder`, `AudioContext`, medidor de nivel, reproductor, aporte libre, hoja de cola sin conexión y pantalla final) a `src/app/grabar/[token]/RecorderWorkspace.tsx` cargado mediante `next/dynamic(..., { ssr: false })` únicamente tras aceptar el consentimiento o detectar identidad previa en `localStorage`.
   - JS específico de ruta en `next build`: `6.75 kB` → **`3.79 kB`** (`First Load JS`: `110 kB` → `107 kB`, reducción del **54.7 %** en JS propio de la ruta).

### Comparativa antes / después (medición real en Chromium + `next start`)

| Ruta | Métrica | Antes | Después | Diferencia |
| --- | --- | ---: | ---: | ---: |
| `/grabar/tkn_DEMO_VALIDO` | JS total transferido (gzip) | 111,362 B (~108.8 KB) | **106,888 B (~104.4 KB)** | **-4,474 B (-4.0 %)** |
| `/grabar/tkn_DEMO_VALIDO` | JS propio de ruta (`next build`) | 8.36 kB | **3.79 kB** | **-4.57 kB (-54.7 %)** |
| `/grabar/tkn_DEMO_VALIDO` | CSS total transferido (gzip) | 3,251 B (~3.17 KB) | **3,251 B (~3.17 KB)** | 0 B |
| `/admin` | JS total transferido (gzip) | 107,364 B (~104.8 KB) | **107,472 B (~105.0 KB)** | +108 B (variación de hash/chunk) |
| `/admin` | JS propio de ruta (`next build`) | 162 B | **162 B** | 0 B |
| `/admin` | CSS total transferido (gzip) | 3,251 B (~3.17 KB) | **3,251 B (~3.17 KB)** | 0 B |

### Verificación tras Encargo 2
- `npm run typecheck`: **0 errores**.
- `npm run lint`: **0 warnings, 0 errores**.
- `npm run build`: **éxito**.
- `npm test` (Vitest): **5/5 archivos, 10/10 pruebas aprobadas**.
- `npm run test:e2e` (Playwright): **4/4 pruebas aprobadas**.
