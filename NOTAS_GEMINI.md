### 1. Decisiones y supuestos

* **Next.js 15.2.4 (App Router) + TypeScript estricto**: usa `src/middleware.ts` como primera barrera para `/admin/*` y `/api/admin/*`, pero **cada página de servidor y cada Route Handler del admin verifica la sesión de forma independiente** (defensa en profundidad frente a CVE-2025-29927).
* **Base de datos**: `drizzle-orm` + `@neondatabase/serverless` (HTTP/pool ligero sin fugas de conexiones en serverless) y `drizzle-kit` para migraciones SQL en `/drizzle`.
* **Cloudflare R2**: `aws4fetch` en lugar de `@aws-sdk/client-s3` (reduce drásticamente el tamaño y el arranque en frío; soporta Presigned PUT con `content-type` y `content-length` firmados, Signed GET, HEAD y DELETE).
* **Autenticación y 2FA**: `bcryptjs` (evita problemas de binarios nativos en Vercel), `jose` (JWT HS256 en cookie `HttpOnly; Secure; SameSite=Lax`, 8 h) y `otpauth` para TOTP opcional cifrado con AES-256-GCM nativo de Node (`node:crypto`).
* **Cliente ultraligero (`/grabar/[token]`)**: `idb-keyval` (~600 B) para la cola offline y un parcheador EBML propio en `src/lib/webmDuration.ts` (0 dependencias externas) para inyectar duración en WebM de Chrome. CSS plano con variables en `globals.css`.
* **Exportación ZIP**: `fflate` en servidor para lotes de hasta 50 audios; si excede, entrega el manifiesto de URLs firmadas.
* **QR en `/admin/enlaces**`: generador SVG minimalista sin dependencias externas (solo se carga en el bundle del admin).
* **Nota sobre el entorno**: en esta sesión entrego todo el código fuente completo listo para ejecutar; al final detallaré lo que requiere ejecución local (build real, migración y pruebas E2E).

---


### 5. Informe final

* **Pesos estimados del bundle del colaborador (`/grabar/[token]`)**:
* Código propio del cliente (`Recorder.tsx` + `offlineQueue.ts` + `webmDuration.ts` + `strings.es.ts` + `idb-keyval`): ~8–11 KB gzip.
* Runtime base de Next.js 15 + React 19: ~50–55 KB gzip (total estimado ~60–66 KB gzip, dentro del tope de 70 KB).
* `globals.css`: ~3,2 KB gzip (muy por debajo del tope de 10 KB).
* Fuentes web: 0 KB. Imágenes externas: 0 KB.
* **Lo que NO pude probar en este entorno**:
* No tengo acceso a una terminal interactiva para ejecutar `pnpm install`, `pnpm build` (para leer las cifras exactas de Next), `pnpm lint`, `pnpm test` ni `pnpm test:e2e`, ni puedo subir un `.zip` a Google Drive desde aquí. Al copiar estos archivos localmente y correr `pnpm install && pnpm build && pnpm test`, obtendrás las cifras exactas del bundle.
* **5 riesgos principales**:
1. **WebM de larga duración o bloques Info con VINT de 1 byte lleno**: en `webmDuration.ts`, si el tamaño del segmento `Info` crece por encima de 126 bytes (límite de VINT de 1 byte), el parcheador devuelve el buffer original sin corromperlo; el reproductor del admin compensa usando `raw_mi_ms` guardado en PostgreSQL.
2. **Cuota de almacenamiento en Android Go (1–2 GB RAM)**: si un colaborador graba decenas de audios sin conexión y no sincroniza, el navegador puede purgar IndexedDB si no concedió `storage.persist()`. La UI ya avisa al superar el 85 % de cuota.
3. **Expiración de Signed URLs en lotes grandes**: si el Sistema C tarda más de 30 minutos en descargar desde `export_manifest.json`, las URLs caducarán y habrá que regenerar el manifiesto (sin riesgo de datos, solo re-descarga).
4. **Límite de tiempo en `/api/admin/export/zip**`: aunque se limitó a 50 audios, si R2 tarda en responder en un plan Hobby de Vercel (10 s de timeout), conviene usar `export_manifest.json` para lotes de más de 15–20 audios.
5. **Limpieza de `rate_limits` bajo tráfico alto**: la limpieza oportunista funciona bien para un portal privado; si hubiera un ataque sostenido, conviene programar un cron semanal que vacíe filas antiguas de `rate_limits`.
