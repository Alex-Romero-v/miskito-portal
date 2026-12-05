# CAMBIOS — Portal Voz Miskito v5 (ronda Claude): arquitectura para gama baja, grabador estilo Apple y admin rediseñado

Fecha: 2026-12-05 · Base: `19fe7af`. Informe detallado con cifras ANTES/DESPUÉS: **`INFORME_ARQUITECTURA_GAMA_BAJA.md`**.

## 1. Arquitectura para teléfonos de gama baja (prioridad 1)
- **Grabador dividido**: `RecorderWorkspace.tsx` 1.625 → 626 líneas; nuevos `workspace/useCapture.ts`, `workspace/useUploadQueue.ts`, `PickScreen`, `RecordScreen`, `ReviewScreen`, `FreeFormScreen`, `ThanksScreen`, `QueueSheet` (diferida), `icons.tsx`; `CategorySheet.tsx` + `CategoryIcon.tsx` (diferidas), `categoryColors.ts`.
- **Lista virtualizada propia** (`src/components/VirtualList.tsx`): con 527 frases el DOM tiene 18 filas como máximo (antes 225+ y creciendo); búsqueda con índice precalculado + `useDeferredValue`.
- **Sin destello de bienvenida** para quien vuelve (script en línea + esqueleto): CLS 0,409 → 0. Grabador importado estáticamente (un viaje de red menos en 3G).
- **Captura de audio robusta** (`src/lib/audioCapture.ts`): códecs WebM/MP4/Ogg con respaldo WAV, errores clasificados (permiso, sin micrófono, ocupado, interrupción por llamada/pantalla/cambio de app, tamaño), límites del servidor, liberación de micrófono y `AudioContext`, medidor y cronómetro sin re-renderizar React, Blob fuera del estado.
- **Cola sin conexión** (`src/lib/offlineQueue.ts`, mejorada): retroceso con fluctuación, temporizador de reintento, errores permanentes marcados sin borrar nada, 409 idempotente, bloqueo entre pestañas (Web Locks), control de cuota antes de guardar, `storage.persist()`, Background Sync opcional.
- **Service worker v3** (`public/sw.js`): cachés versionadas y recortadas, página del grabador red-primero con copia sin conexión (máx. 3 enlaces), nunca `/api`, `/admin`, audio ni RSC; página «Sin conexión» clara.
- Banco de frases: tope 500 → 3000 (el 500 recortaba en silencio; la captura de Alex mostraba «1/500»).
- `fflate` solo al pulsar «Descargar ZIP». API `GET /api/contribute/session?fields=done` (aditivo).
- Auditoría reproducible: `tools/perf-audit.mjs` + `tools/perf-budgets.json` (`npm run perf`, fuera de `npm test`).

## 2. Grabador «estilo Apple» (prioridad 2)
- Sistema visual nuevo (`globals.css` reescrito): pila de fuentes del sistema (0 KB), un acento azul, colores de tema solo como punto/detalle, radios coherentes, sin sombras pesadas, **modo oscuro**, `safe-area-inset`, animaciones de 150–300 ms solo con `transform`/`opacity`, pulso suave al grabar, hoja inferior que sube; nada de movimiento con `prefers-reduced-motion` o modo ligero.
- **Chips de tema con el nombre completo** (se acabó «Adjetivos y…»): riel desplazable con desvanecido como indicador; hoja «Temas» con tarjetas grandes. Navegación de categorías y **Saltar** conservados (barra fija en todos los pasos, bloqueo al grabar, botón grande «Saltar frase»).
- Una acción principal por pantalla: «Grabar la siguiente» (píldora) y «+ Aporte libre» como secundaria; progreso «302 de 527 grabadas» sin ruido; buscador y pestañas Pendientes/Grabadas/Todas más limpios.
- Flujo elegir → grabar (botón rojo de 104 px) → «Escucha tu grabación.» → Enviar → siguiente. Estado de envíos en lenguaje sencillo («Esperando señal», «Nuevo intento en 30 s», «Nada se borra de tu teléfono hasta que el servidor confirma»).
- Revisado a 320, 360 y 412 px, claro y oscuro (capturas en `ronda-claude-portal-v5/capturas-resultado/`).

## 3. Administrador rediseñado (prioridad 3)
- Navegación de 6 secciones (**Inicio, Revisar, Frases, Enlaces, Exportar, Privacidad**) con sección activa; arriba en escritorio, **barra inferior con iconos en móvil**; contador de «por revisar».
- **Inicio**: «siguiente acción» sugerida, tarjetas de cifras (por revisar, aprobadas, frases pendientes, enlaces activos), avance por tema con nombres legibles.
- **Revisar**: un solo filtro, tarjeta única con botones grandes Aprobar/Rechazar, atajos visibles en escritorio (Espacio, A, R, J/K), lista lateral en escritorio y **paginación «Cargar más»** (antes solo se veían 30).
- **Privacidad** vuelve a ser sección propia (`/admin/privacidad`: marcar anonimizadas + purga); Exportar enlaza a ella. Frases y Enlaces con cabeceras claras y estados vacíos amistosos. Login con TOTP, aprobar/rechazar, importar/editar frases, enlaces, exportación ZIP/manifiesto y purga siguen igual.

## 4. Archivos
- **Nuevos**: `src/lib/audioCapture.ts`, `src/components/VirtualList.tsx`, `src/components/Sheet.tsx`, `src/app/grabar/[token]/{CategorySheet,CategoryIcon}.tsx`, `src/app/grabar/[token]/categoryColors.ts`, `src/app/grabar/[token]/workspace/*`, `src/app/admin/privacidad/AnonymizeStep.tsx`, `tools/perf-audit.mjs`, `tools/perf-budgets.json`, `tests/unit/offlineQueueV5.test.ts`, `tests/unit/audioCapture.test.ts`, `tests/e2e/v5.spec.ts`, `INFORME_ARQUITECTURA_GAMA_BAJA.md`.
- **Modificados**: `RecorderWorkspace.tsx`, `Recorder.tsx`, `CategoryNav.tsx`, `grabar/[token]/page.tsx`, `src/lib/{offlineQueue,promptPicker,strings.es}.ts`, `public/sw.js`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/admin/{layout,AdminNav,page}.tsx`, `admin/revisar/ReviewClient.tsx`, `admin/exportar/{page,ExportClient}.tsx`, `admin/privacidad/page.tsx`, `admin/frases/PromptsClient.tsx`, `admin/enlaces/LinksClient.tsx`, `api/contribute/session/route.ts`, `tests/e2e/mock-neon-r2.cjs` (enlace `tkn_DEMO_GRANDE` con 520 frases, conteos reales, `MOCK_BIG=1`), `tests/unit/{offlineQueue,promptPicker}.test.ts`, `playwright.config.ts` (`workers: 1`: el mock tiene estado), `package.json` (script `perf`).

## 5. Base de datos y API
- **Sin migraciones** (no hizo falta ningún cambio de esquema). API compatible: solo se añadió el parámetro opcional `fields=done` en `/api/contribute/session`.

## 6. Verificación (build en copia temporal sin `.env*`, mock de BD/almacenamiento)
| Comando | Resultado |
|---|---|
| `npm run typecheck` | ✅ sin errores |
| `npm run lint` | ✅ sin avisos |
| `npm test` | ✅ 73/73 (11 archivos; 2 nuevos) |
| `npm run test:e2e` | ✅ 15/15 (8 previas + 7 nuevas) |
| `npm run build` | ✅ `/grabar/[token]` 120 kB First Load (102 kB compartidos de React/Next) |
| Lighthouse accesibilidad | ✅ 100 en `/grabar`, `/admin`, `/admin/revisar`, `/admin/frases` |

Nota para e2e local: el middleware anti-CSRF compara con `localhost`; usar `PLAYWRIGHT_BASE_URL=http://localhost:<puerto>` (no `127.0.0.1`).

## 7. Pendientes
- Probar en teléfonos reales (Android Go, iPhone) — no había dispositivo.
- Paginar la API de `/admin/frases`; activar Skew Protection en Vercel. Ver §9 del informe.

LISTO PARA DESPLEGAR: sí

---

# CAMBIOS — Portal Voz Miskito v5 (categorías visibles)

Fecha: 2026-12-05 · Base: v4 (sin cambios en BD, API, admin ni lógica de grabación/subida/cola).

## 1. Resumen de mejoras

### Navegación persistente de categorías en todo el flujo del colaborador
- **Barra pegajosa (`CategoryNav.tsx`)**: montada justo debajo de «Voz Miskito» en los cinco pasos posteriores al consentimiento (`pick`, `record`, `review`, `thanks` y `free_form`), y ausente en bienvenida, enlace inválido y panel admin.
  - Riel horizontal táctil (`overflow-x: auto`, sin scroll horizontal de página) con degradado lateral sutil para indicar desplazamiento.
  - Chip **«Todos los temas»** + un chip por cada categoría con **icono SVG inline**, **color estable por tema** (paletas verificadas WCAG AA ≥ 5,5:1), **nombre legible con tildes** (sin alterar `unit_id` en base de datos) y **progreso `hecho/total`** actualizado en vivo al grabar.
  - El chip activo destaca con color sólido de alto contraste y se desplaza automáticamente a la vista (`scrollIntoView`, respetando `prefers-reduced-motion`).
  - Botón fijo **«Temas»** (`aria-label="Ver todos los temas"`) que abre una **hoja inferior / panel con cuadrícula de tarjetas grandes** con las 15 categorías (nombre completo sin recortes, icono, barra de avance y conteo `hecho/total`), cerrable mediante botón «Cerrar», toque en el fondo o tecla `Escape`.
- **Cambio directo desde grabar, revisar, gracias y aporte libre**: al pulsar cualquier categoría (en el riel o en la cuadrícula) sin estar grabando, se aplica el filtro, se sale de la pantalla actual sin perder nada ya enviado y se abre de inmediato la siguiente frase pendiente de ese tema (o la lista filtrada si ya se completó).
- **Protección durante la grabación**: mientras `isRecording` es verdadero, los chips y el botón «Temas» quedan deshabilitados (y la hoja se cierra si estuviera abierta) para impedir perder una toma en curso.
- **Sustitución del `<select>` nativo**: se eliminó el desplegable nativo `#pick-unit` de la pantalla de lista (`pick`), manteniendo intactos el buscador, las pestañas Pendientes / Grabadas / Todas, «+ Aporte libre», la paginación de 40 en 40 y la cola sin conexión.

### Corrección de `findNext` (sin saltos silenciosos a otro tema)
- Se añadió `pickNextPendingForUnit` en `src/lib/promptPicker.ts` y se conectó en `RecorderWorkspace.tsx`.
- Cuando hay un tema seleccionado (`unitFilter !== ""`), **«Grabar la siguiente»**, el avance automático tras enviar («Guardada ✓ Aquí va la siguiente.») y **«Saltar frase»** se mantienen estrictamente dentro de ese tema.
- Al completar todas las frases de un tema, ya no salta en silencio a otra categoría: vuelve a la lista con aviso claro (`¡Terminaste «…»! Elige otro tema para seguir.`), muestra `allDoneHere` y ofrece un botón directo **«Ver todos los temas»**. Con «Todos los temas» activo, el recorrido sigue abarcando todas las pendientes.

### Botón «Saltar frase» grande y evidente
- Se retiró el enlace pequeño `Saltar ›` de la barra superior de `record` (donde podía confundirse con `‹ Frases`).
- Ahora aparece como un botón táctil amplio (`min-height: 48px`, ancho completo, `.btn-skip`) con icono SVG de salto debajo del grabador. Sigue sin borrar grabaciones: solo guarda la marca en `localStorage` (`vm_skipped_v1_*`), muestra `skippedFlash`, avanza a la siguiente pendiente del tema actual y deja la frase saltada disponible en la lista. Si no queda ninguna otra pendiente en ese tema, regresa a la lista avisando al usuario.

### Etiquetas legibles sin tocar la base de datos
- `UNIT_LABELS` en `src/lib/promptPicker.ts` mejora la presentación visual con tildes y preposiciones («Diálogo de salud», «Frases básicas», «Lenguaje teocrático», «Ministerio teocrático», «Posesivos y partes del cuerpo», «Pronombres átonos e irregulares», «Saludos y básicos», etc.) conservando intactos los 15 `unit_id` en PostgreSQL y un respaldo automático para cualquier `unit_id` futuro o de prueba.

## 2. Accesibilidad y móviles (320px / 360×740)
- **Objetivos táctiles ≥ 44×44 px** en todos los chips, el botón «Temas», el botón «Cerrar», las tarjetas de la cuadrícula (`min-height: 92px`) y «Saltar frase» (`min-height: 48px`).
- **Tipografía ≥ 14 px** en etiquetas de categoría (truncadas con ellipsis en el riel para dejar ver el siguiente chip; completas y sin recortes en la cuadrícula).
- **Contraste WCAG AA comprobado** en todas las paletas (texto sobre fondo claro entre `7,78:1` y `15,23:1`; texto blanco sobre chip/tarjeta activa entre `5,57:1` y `8,53:1`).
- **Semántica y teclado**: `role="tablist"` y `role="tab"` con `aria-selected`, `aria-label` descriptivo (`"<Tema>, X de Y grabadas[, seleccionada]"`), navegación con flechas (`ArrowLeft`, `ArrowRight`, `Home`, `End`), `role="dialog"` + `aria-modal="true"` con cierre por `Escape` y foco inicial en «Cerrar».
- **Sin librerías nuevas**: iconos SVG inline ligeros; respeto a `prefers-reduced-motion` y `[data-lite]`. Service worker (`public/sw.js`) intacto.

## 3. Archivos añadidos y modificados
- **Nuevo**: `src/app/grabar/[token]/CategoryNav.tsx` — barra sticky de chips, iconos SVG, paletas AA, hoja de cuadrícula de temas y `CategoryBadge`.
- **Modificado**: `src/app/grabar/[token]/RecorderWorkspace.tsx` — integración de `CategoryNav` en los 5 pasos, `findNext` estricto por tema, `handleSelectUnit`, bloqueo al grabar, botón «Saltar frase» prominente y retirada del `<select>` nativo.
- **Modificado**: `src/lib/promptPicker.ts` — mapa `UNIT_LABELS` y función pura `pickNextPendingForUnit`.
- **Modificado**: `src/lib/strings.es.ts` — textos `STRINGS.categories` y `STRINGS.recorder.skipPhraseBtn`.
- **Modificado**: `src/app/globals.css` — estilos v5 para `.cat-bar`, `.cat-rail`, `.cat-chip`, `.cat-all-btn`, `.cat-sheet-*`, `.cat-grid`, `.cat-card`, `.prompt-unit-badge`, `.btn-skip` y `.page-shell-with-cats`.
- **Modificado**: `tests/unit/promptPicker.test.ts` — pruebas de etiquetas con tildes y de `pickNextPendingForUnit` (sin salto silencioso entre temas).
- **Modificado**: `tests/e2e/portal.spec.ts` — nueva prueba E2E completa a `360×740` (categorías en lista y grabar, sin overflow, targets ≥ 44 px, hoja de temas + `Escape`, cambio de tema desde grabar, bloqueo durante grabación, «Saltar frase», avance automático y fin de tema sin saltar a otro).
- **Modificado**: `CAMBIOS.md` — esta sección v5.

## 4. Cómo probar y verificación
> Nota de entorno: el zip de origen (`portal_fuente.zip`) no incluía `node_modules` y el entorno de ejecución trabaja sin salida a internet para `npm install`, por lo que `tsc`, `eslint`, `vitest`, `next build` y `playwright` no pudieron ejecutarse dentro de este contenedor. Sí se verificaron en Node.js las 19 aserciones lógicas de `promptPicker.ts` (incluyendo `pickNextPendingForUnit` y `UNIT_LABELS`), el contraste matemático WCAG AA de las 9 paletas y la integridad estática de imports, tipos estrictos (`strict: true`, `noUncheckedIndexedAccess: true`), JSX y CSS.

Comandos para validar en tu equipo antes de desplegar:
```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
npx playwright test
```

---

# CAMBIOS — Portal Voz Miskito v4

Fecha: 2026-12-05 · Base: v3 (sin cambios visuales ni de navegación).

## 1. Revisión exhaustiva del código (hallazgos y arreglos)

### Seguridad
- **SSRF y posible filtración de `BLOB_READ_WRITE_TOKEN` vía `raw_mi_url`** (`src/lib/storage.ts`, `src/app/api/contribute/confirm/route.ts`): `confirm` priorizaba `raw_mi_url` enviada por el cliente y `headObject`/`getObjectBytes` le enviaban el header `Authorization: Bearer`. **Arreglo**: se agregó `isTrustedVercelBlobUrl()` (solo `https://` en `blob.vercel-storage.com` o `*.blob.vercel-storage.com`) en todas las operaciones de Vercel Blob, y `confirm` ahora prioriza siempre `existing.rawMiUrl` registrada por el servidor en `upload-blob`, rechazando con `400 invalid_blob_url` cualquier URL fuera de ese dominio.
- **IDOR por `client_uuid` y suplantación de `raw_mi_key`** (`src/app/api/contribute/upload-url/route.ts`, `confirm/route.ts`, `register/route.ts`, `session/route.ts`, `upload-blob/route.ts`):
  - `upload-url` y `confirm` no verificaban que un registro existente con el mismo `client_uuid` perteneciera al mismo `contributor_id`; ahora devuelven `403 client_uuid_conflict` si pertenece a otro colaborador.
  - `confirm` no validaba que `raw_mi_key` correspondiera a `client_uuid` ni exigía `consent_given = true` ni tenía rate limit; se añadieron las tres protecciones (`40 req / 10 min`).
  - `register` aceptaba `x-client-uuid` de otro enlace de invitación; ahora exige coincidencia con `invite_link_id`.
  - `session` ahora comprueba que `contributor_id` pertenezca al enlace y excluye grabaciones en papelera (`deleted_at IS NULL`) al calcular `done_prompt_ids`.
  - `upload-blob` ahora rechaza payloads mayores a `MAX_AUDIO_BYTES` antes de leer el cuerpo (`413`) y bloquea la sobrescritura (`409 already_confirmed`) de grabaciones ya en estado terminal (`verified`, `approved`, `anonymized`, `rejected`).
- **Defensa adicional contra CSRF en el panel admin** (`src/middleware.ts`): las peticiones mutadoras (`POST`/`PATCH`/`PUT`/`DELETE`) hacia `/api/admin/*` ahora rechazan con `403 csrf_rejected` si `Sec-Fetch-Site: cross-site` o si el header `Origin` difiere del origen actual (sin afectar clientes CLI sin `Origin` como `tools/download-all.mjs`).
- **Prevención de Zip Slip / Path Traversal en exportaciones** (`src/lib/storage.ts`, `src/app/api/admin/export/manifest/route.ts`, `export/zip/route.ts`, `tools/download-all.mjs`): se creó `sanitizeFilenameSegment()` para sanear `prompt_id` y `anon_code` al armar rutas dentro del ZIP y manifiestos, y se aplicó `path.basename()` en `tools/download-all.mjs`.
- **Generación criptográfica de código anónimo** (`src/lib/validate.ts`): `generateAnonCode()` ahora usa `crypto.getRandomValues` en lugar de `Math.random()`.

### Condiciones de carrera, lógica y validación
- **Condición de carrera TOCTOU en el limitador de tasa** (`src/lib/rateLimit.ts`): `checkRateLimit` hacía `SELECT` seguido de `UPDATE`. **Arreglo**: se reemplazó por una operación atómica `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` con `CASE WHEN` sobre `window_start`.
- **Discrepancia de límite de longitud entre frases (300) y grabaciones (200)** (`src/lib/validate.ts`): una frase de 201–300 caracteres importada o editada fallaba con `400` al grabarse. **Arreglo**: se unificó el límite de `text_es` y `text_mi` a `300` caracteres en `uploadUrlSchema` y `confirmRecordingSchema`. También se añadió `audio/wave` a `mimeToExtension()` en `src/lib/storage.ts`.
- **Filtro de fecha límite superior `to` excluyente** (`src/lib/validate.ts`, `recordings/route.ts`, `export/manifest/route.ts`, `export/zip/route.ts`): una fecha `YYYY-MM-DD` se interpretaba como `00:00:00Z` y dejaba fuera todo ese día. **Arreglo**: helper `parseEndDateParam()` que ajusta `YYYY-MM-DD` a `23:59:59.999Z`.
- **Comodines LIKE sin escapar, BOM UTF-8 en CSV y UUIDs en `purge-raw`**:
  - `recordings/route.ts`: se escapan `%`, `_` y `\` en la búsqueda `ilike`.
  - `prompts/import/route.ts` y `tools/seed-prompts.ts`: se elimina el BOM UTF-8 (`\uFEFF`) al inicio de archivos CSV exportados desde Excel/LibreOffice, se agregó un tope seguro de `5000` filas por importación y registro en `audit_log`.
  - `recordings/purge-raw/route.ts`: se valida formato UUID en `ids` también durante `dry_run=1` para evitar errores `500` de Postgres.

### Rendimiento móvil (360×740), modo sin conexión y accesibilidad
- **Service Worker desactualizado con enlaces revocados o frases editadas** (`public/sw.js`): `/grabar/*` usaba cache-first y devolvía `undefined` si fallaban red y caché. **Arreglo**: se subió a `vm-shell-v2`, se cambió `/grabar/*` a **Network-First con respaldo en caché** (y borrado de caché si el servidor responde `404`/`410`), manteniendo Cache-First solo para `/_next/static/*`, y devolviendo una `Response` 503 limpia sin conexión.
- **Concurrencia y bloqueos de red 2G/3G en la cola offline** (`src/lib/offlineQueue.ts`): se añadió un mutex (`withQueueLock`) para mutaciones sobre `META_QUEUE_KEY`, un lock de reentrada en `processQueueSerial()` (evita envíos duplicados ante eventos simultáneos `online` + toque manual) y timeouts con `AbortController` también en los pasos `upload-url` y `confirm`.
- **Grabador móvil y doble envío** (`src/app/grabar/[token]/RecorderWorkspace.tsx`, `src/lib/wavRecorder.ts`):
  - Guard contra doble toque en «Enviar» (`sendingRef` + botón deshabilitado mientras guarda).
  - Separación de `useEffect` de desmontaje respecto al de `URL.revokeObjectURL(recordedUrl)`.
  - Validación de tamaño mínimo (`>= 100` bytes) y MIME permitido en la subida alternativa de archivo (`handleFileFallback`).
  - Captura de rechazos de `audio.play()`, `aria-label` en `role="progressbar"`, cierre con `Escape` y clic en el fondo de la hoja de estado.
  - En `wavRecorder.ts`: `stop()` idempotente, reanudación de `AudioContext` suspendido y limpieza inmediata de `onaudioprocess` y buffers PCM.
- **Panel admin — carreras y accesibilidad** (`ReviewClient.tsx`, `LinksClient.tsx`, `PrivacyClient.tsx`):
  - `ReviewClient.tsx`: cancelación de peticiones `play` obsoletas con `AbortController` al navegar rápido con `J`/`K`, soporte de teclado (`ArrowLeft`/`ArrowRight`) en el control `role="slider"` del audio, captura de rechazos de `play()` y avisos de error visibles si falla guardar/borrar.
  - `LinksClient.tsx`: bloqueo contra doble creación (`creating`) y confirmación `"Copiado ✓"` con respaldo también al copiar el enlace recién creado.
  - `PrivacyClient.tsx`: cierre con `Escape` en el diálogo de purga y aviso de error si falla «Simular».

## 2. Función nueva: editar, desactivar y eliminar vocabulario (`/admin/frases`)

- **Interfaz en línea sin alterar el diseño v3** (`src/app/admin/frases/PromptsClient.tsx`, `src/app/globals.css`):
  - Cada fila de la pestaña **Frases** cuenta con **Editar**, **Desactivar / Activar** y **Eliminar**.
  - Al pulsar **Editar**, se abre el formulario en línea con **Miskito** (`text_mi`), **Español** (`text_es`), **Tema (`unit_id`)**, **Glosa literal**, **Nota gramatical** y **Guía fonética**, con **Guardar** y **Cancelar**, validación en cliente y servidor, y aviso de guardado (`role="status"`).
  - Al desactivar o eliminar siempre se pide confirmación explícita. Si la frase **ya tiene grabaciones**, nunca se borra físicamente: la confirmación avisa y el servidor únicamente la desactiva (`is_active = false`). Si **no tiene grabaciones**, se elimina de la base de datos.
  - Si se edita el texto en miskito o español de una frase que ya tiene grabaciones, se muestra un aviso preventivo, se conservan íntegras las grabaciones existentes y se guarda el texto anterior junto con la fecha del cambio.
- **API protegida** (`src/app/api/admin/prompts/[id]/route.ts`, `src/lib/promptEdit.ts`):
  - `PATCH /api/admin/prompts/[id]` y `DELETE /api/admin/prompts/[id]`, protegidos por el middleware `/api/admin/:path*` y `getAdminSession()`.
  - Registra las acciones `prompt_update`, `prompt_deactivate` y `prompt_delete` en `audit_log`.
- **Trazabilidad en la exportación** (`export/manifest/route.ts`, `export/zip/route.ts`, `ExportClient.tsx`, `tools/download-all.mjs`):
  - Tanto JSON, CSV, ZIP (servidor y navegador) como el descargador CLI incluyen ahora: `prompt_text_version`, `prompt_current_text_version`, `prompt_text_matches_current`, `prompt_text_changed_at`, `prompt_previous_text_mi` y `prompt_previous_text_es`. Así cada audio indica con exactitud si corresponde al texto actual o a una versión previa de la frase.
- **Pruebas nuevas**:
  - Unitarias (Vitest): `tests/unit/promptEdit.test.ts` (validación, reglas de versionado, protección de borrado con grabaciones, metadatos de exportación) + ampliaciones en `tests/unit/storage.test.ts` y `tests/unit/validate.test.ts`.
  - E2E (Playwright): nuevo caso en `tests/e2e/portal.spec.ts` (a 360×740) cubriendo protección 401 sin sesión, edición en línea de frase con grabaciones, verificación de versión anterior en `/api/admin/export/manifest`, desactivación segura al intentar eliminar una frase con grabaciones y eliminación real de una frase sin grabaciones, con soporte completo en `tests/e2e/mock-neon-r2.cjs`.

## 3. Migración de base de datos (`0003_prompt_editing_and_revisions.sql`)

- **Archivo**: `drizzle/0003_prompt_editing_and_revisions.sql` (registrada en `drizzle/meta/_journal.json`).
- **100% aditiva y segura con los datos existentes** (usa `ADD COLUMN IF NOT EXISTS` y `CREATE TABLE IF NOT EXISTS`):
  1. En `prompts`: agrega `text_version INT NOT NULL DEFAULT 1`, `previous_text_mi TEXT`, `previous_text_es TEXT`, `text_updated_at TIMESTAMPTZ` y el check `text_version >= 1`. Las frases ya existentes quedan automáticamente en versión `1`.
  2. Crea la tabla `prompt_revisions` (`id`, `prompt_id`, `version`, `previous_text_mi`, `previous_text_es`, `new_text_mi`, `new_text_es`, `changed_by`, `changed_at`) con índice `(prompt_id, changed_at DESC)` para conservar historial completo de cada edición.
  3. En `recordings`: agrega `prompt_text_version INT` (nullable). Las grabaciones previas quedan intactas; cuando se edita el texto de su frase, se rellena `prompt_text_version = 1` automáticamente y las grabaciones nuevas guardan la versión vigente.
- **Aplicación antes de desplegar v4**:
  ```bash
  npm run db:migrate
  ```
  (o `pnpm db:migrate`).

---

# CAMBIOS — Portal Voz Miskito v3

Fecha: 2026-12-04 · Base: commit `063dc36` (v2). Los cambios están **sin commit** en el árbol de trabajo.

## 1. Colaborador (`/grabar/[token]`)

Antes: una cola lineal forzada («1 de 5») + «Aporte libre». Ahora el nativo **explora y elige**:

- **Pantalla nueva «Elige una frase»** (es lo primero que se ve tras el consentimiento):
  - Avance «X de N grabadas» con barra.
  - Botón grande **«Grabar la siguiente»** (un toque, para quien no quiere elegir) y **«+ Aporte libre»** siempre a la vista.
  - **Búsqueda** en miskito o español (sin importar tildes, mayúsculas ni signos; todas las palabras deben coincidir).
  - **Tema**: selector con los `unit_id` existentes y su avance («Unidad 02 familia (1/3)»). Solo aparece si hay más de un tema.
  - Filtro de 3 pestañas: **Pendientes (n) / Grabadas (n) / Todas**. Las grabadas llevan ✓.
  - Lista paginada de 40 en 40 («Ver más») para cuidar los teléfonos de gama baja.
- **Pantalla de grabación**: arriba «‹ Frases» (volver a la lista) y **«Saltar ›» siempre disponible** (antes solo salía tras 5 intentos). La tarjeta muestra el tema y avisa si esa frase «ya la grabaste» (se puede repetir).
- **Flujo**: elegir → grabar → escuchar → enviar → pasa **sola a la siguiente pendiente** (primero dentro del tema elegido, luego en todas), con aviso «Guardada ✓ Aquí va la siguiente.». Las frases saltadas se ofrecen al final, cuando no queda otra.
- **Aporte libre**: primero se pide la frase en miskito y luego en español, un solo botón «Grabar esta frase». Al enviar vuelve a la lista con «Aporte guardado ✓».
- **Hecho/pendiente** se calcula uniendo: lo que dice el servidor (nuevo campo `done_prompt_ids`), la cola sin conexión y el historial de enviados del teléfono. Se guarda en `localStorage` para verse también sin señal. Las saltadas también se recuerdan por enlace.
- Se mantienen sin cambios: consentimiento, código anónimo, región, cola IndexedDB sin conexión, reintentos, hoja «Estado de envíos», subida de archivo si se niega el micrófono, aviso de espacio y textos de privacidad.
- **Arreglo de un fallo previo (de v2)**: la primera grabación hecha **sin conexión** se quedaba trabada al pulsar «Detener», porque el módulo `webmDuration` se cargaba en diferido justo en ese momento y sin red no llegaba. Ahora los módulos diferidos (`webmDuration`, `wavRecorder`, `offlineQueue`) se precargan al abrir la pantalla (quedan en la caché del service worker) y, si aun así fallara, se usa el audio sin la corrección de duración en vez de bloquearse. La E2E sin conexión, que antes fallaba, ahora pasa.

## 2. Administrador (`/admin`)

- **Navegación**: se quitó el menú «Secciones» y el correo en la barra. Ahora hay pestañas fijas y cortas: **Inicio · Revisar · Frases · Enlaces · Exportar** y «Salir» (el correo aparece al pasar el cursor).
- **Inicio**: 3 cifras (Por revisar, Aprobadas, Frases grabadas de N) + avance por tema. El aviso de voces originales por borrar solo sale si hay alguna.
- **Revisar**: un solo filtro **Pendientes / Aprobadas / Rechazadas**. Una tarjeta grande con reproducir, texto miskito/español editable y **Rechazar / Aprobar**; «‹ Anterior / Siguiente ›» y la lista debajo para saltar a otra. Plegado en **«Avanzado»**: otros estados (anonimizadas, recibidas, subiendo, todas), filtro por tema y «Mostrar también la papelera». Plegado en **«Más opciones»**: glosa, nota gramatical, notas de revisión, datos técnicos (formato, tamaño, SHA-256, dispositivo, enlace), velocidad 0,75×, mover a papelera / restaurar y atajos de teclado (siguen funcionando: Espacio, A, R, J, K). `/admin/revisar?status=…` sigue funcionando.
- **Frases**: lista simple (miskito, español, tema, tomas) con búsqueda (sin tildes) y tema; activar/desactivar en cada fila. **Importar CSV/JSON** queda plegado, con el mismo paso de revisión previa (dry-run) antes de importar.
- **Enlaces**: solo «Nombre del enlace» + **Crear**. Vencimiento y topes de personas/grabaciones quedan plegados en «Límites (opcional)». Tras crear: enlace + «Copiar enlace» + QR plegado. En la lista, cada enlace activo tiene **Copiar** y **Revocar**.
- **Exportar** (absorbe Privacidad):
  - Arriba solo «Qué grabaciones» (por defecto **Aprobadas**), el conteo y tamaño, **Descargar ZIP** y **Descargar lista (CSV)**.
  - Plegado «Más filtros y formatos»: tema, código de colaborador, fechas, incluir papelera, manifiesto JSON.
  - Plegado **«Privacidad»** con dos pasos claros: 1) marcar aprobadas como anonimizadas (motor), 2) borrar voces originales (Simular / Borrar con confirmación «ELIMINAR», reintentar fallidos, lista plegada).
  - `/admin/privacidad` sigue existiendo y **redirige a `/admin/exportar#privacidad`** (se abre plegado ya desplegado).

Todas las funciones previas siguen disponibles: aprobar/rechazar/editar/papelera/restaurar, gestión e importación de frases, enlaces (crear, límites, QR, revocar), exportación ZIP/CSV/JSON y anonimizar + purga.

## 3. Compatibilidad, API y base de datos

- **Sin migraciones.** No hubo cambios de esquema: los temas usan la columna existente `prompts.unit_id`, y hecho/pendiente sale de `recordings.prompt_id`. No hay nada que aplicar antes del despliegue.
- **API (solo aditivo)**: `GET /api/contribute/session` devuelve además `done_prompt_ids: string[]` (ids de frases que ese colaborador ya grabó). Los campos anteriores (`link_label`, `prompts`, `limits`) no cambian.
- `/grabar/[token]` ahora envía hasta **500** frases activas (antes 40), ordenadas por tema y orden, para poder explorar. El contrato con el servidor (subida, confirmación) no cambió.
- Las claves de `localStorage` del colaborador (`vm_contrib_v1_<token>`) no cambian, así que quien ya entró con `https://miskito-portal.vercel.app/grabar/tkn_FVE34YQ7UNQG` conserva su código anónimo. Claves nuevas: `vm_done_v1_<token>` y `vm_skipped_v1_<token>`.
- Sin librerías nuevas. `/grabar/[token]` pesa 4,45 kB de JS propio (107 kB de carga inicial con lo compartido).

## 4. Archivos tocados

Nuevos:
- `src/lib/promptPicker.ts` — lógica pura: normalizar texto, búsqueda, filtros, resumen por tema, siguiente pendiente con saltadas.
- `tests/unit/promptPicker.test.ts` — 16 pruebas de esa lógica.
- `src/app/admin/privacidad/data.ts` — consulta de candidatos a purga (reutilizada por Exportar).
- `informe/capturas-v3/*.png` — 17 capturas a 360×740 (c = colaborador, a = admin).

Modificados:
- `src/app/grabar/[token]/RecorderWorkspace.tsx`, `src/app/grabar/[token]/page.tsx`
- `src/app/api/contribute/session/route.ts`
- `src/lib/strings.es.ts` (textos nuevos en `STRINGS.picker`)
- `src/app/globals.css` (estilos nuevos al final; no se borró ninguno)
- `src/app/admin/AdminNav.tsx`, `src/app/admin/page.tsx`
- `src/app/admin/revisar/page.tsx`, `src/app/admin/revisar/ReviewClient.tsx`
- `src/app/admin/frases/PromptsClient.tsx`
- `src/app/admin/enlaces/LinksClient.tsx`
- `src/app/admin/exportar/page.tsx`, `src/app/admin/exportar/ExportClient.tsx`
- `src/app/admin/privacidad/page.tsx` (ahora redirige), `src/app/admin/privacidad/PrivacyClient.tsx` (versión compacta incrustada)
- `tests/e2e/portal.spec.ts` (nuevo flujo: lista → «Grabar la siguiente»; selectores de Exportar; URL de subida simulada relativa)
- `tests/e2e/mock-neon-r2.cjs` (5 frases de prueba más en 3 temas; respuestas posicionales para consultas `group by`)

## 5. Verificación

| Comando | Resultado |
|---|---|
| `npm run typecheck` | 0 errores |
| `npm run lint` | 0 avisos, 0 errores |
| `npm test` (Vitest) | **8/8 archivos, 34/34 pruebas** (18 previas + 16 nuevas) |
| `npm run build` | Compilación correcta, 20/20 páginas |
| `npx playwright test` (Chromium, mock local) | **6/6** (incluye grabación sin conexión → reconexión → confirmación, y exportación ZIP) |

Revisión visual: con `next start` en el puerto 3137 sobre una **copia temporal sin `.env*`** y con el mock de Neon/R2 (`tests/e2e/mock-neon-r2.cjs`), **sin datos ni base de datos de producción**. Recorrido a 360×740 de bienvenida, lista, búsqueda, tema, grabar, escuchar, saltar, aporte libre, y en admin Inicio, Revisar (+Avanzado), Frases, Enlaces, Exportar y Privacidad. Ninguna pantalla desborda a lo ancho. Único error de consola: el audio simulado en Revisar apunta a un dominio R2 ficticio del mock (esperable). El servidor y la copia temporal se detuvieron y borraron al terminar.

## 6. Pendiente / notas

- No se probó contra Neon ni Vercel Blob reales (prohibido usar `DATABASE_URL` real). Tras desplegar, conviene abrir el enlace de Alex en un teléfono y grabar una frase de prueba.
- «Grabada» significa que **ese colaborador** ya envió esa frase (aunque luego se rechace). Si se quiere que las rechazadas vuelvan a «Pendientes», bastaría con filtrar por estado en `done_prompt_ids` (cambio pequeño, sin migración).
- Con más de 500 frases activas, el colaborador solo verá las 500 primeras (por tema y orden); subir el tope o paginar en el servidor si el guion crece tanto.
- En el mock, los conteos de colaboradores/grabaciones por enlace salen vacíos (limitación del mock, no del código).
- Textos sin usar que quedaron en `strings.es.ts` (`counter`, `skipHint`, `guidedModeTab`) son inofensivos.

LISTO PARA DESPLEGAR: sí
