# Informe — Arquitectura robusta para teléfonos de gama baja (portal Voz Miskito v5)

Fecha: 2026-12-05 · Base: `main` en `19fe7af` · Autor: Claude (ronda v5) · Sin despliegue ni `git push` (publica Antigravity).

## 1. Perfil objetivo

| Aspecto | Supuesto de diseño |
|---|---|
| Teléfono | Android de 1–2 GB de RAM (Android Go), CPU lenta, pantalla de 320–412 px (referencia 360×740) |
| Navegador | Chrome / WebView antiguos (`browserslist`: Chrome ≥ 80, iOS ≥ 14; se respetó) |
| Red | 3G lenta: ≈ 400 kbit/s, 400 ms de latencia, con cortes |
| Personas | Hablantes nativos de miskito, a menudo con mala señal; textos cortos en español |

## 2. Metodología (cómo se midió)

- **Sin teléfono real** (ver §8). Todo se midió en este equipo con Chromium/Chrome sin interfaz.
- Servidor: `next build` + `next start` en una **copia temporal sin `.env*`** (nunca se leyó `.env.local`), con el mock de BD/almacenamiento `tests/e2e/mock-neon-r2.cjs` y `MOCK_BIG=1` (**527 frases en 15 temas reales + 300 grabaciones**), puertos 3141/3142.
- Script reproducible **`tools/perf-audit.mjs`** (`npm run perf`, no corre en `npm test`), presupuestos en `tools/perf-budgets.json`:
  - Peso de JS/CSS/HTML por ruta **realmente transferido** (gzip -9 y brotli q11 calculados sobre cada respuesta), nº de peticiones. El JS se separa en **crítico** (pedido antes del evento `load`) y **diferido** (precarga posterior para trabajar sin señal).
  - LCP, TBT (suma de tareas largas − 50 ms), CLS y peor interacción (Event Timing ≈ INP) con **CPU ×4 y red 3G lenta emulada por CDP** (400 kbit/s, 400 ms).
  - Nodos del DOM y filas de frases tras **recorrer la lista completa**; heap JS tras **100 interacciones** (búsquedas + cambios de tema) con GC forzado.
  - **Lighthouse 12** (instalado en `/tmp`, no es dependencia del proyecto) en perfil móvil 360×740 con dos perfiles: *Slow 4G* (150 ms, 1,6 Mbit/s, CPU ×4) y *3G lenta* (400 ms, 400 kbit/s, **CPU ×6**), para primera visita, colaborador que vuelve (identidad en `localStorage`), `/admin` y `/admin/revisar`.
- Datos crudos: `ronda-claude-portal-v5/mediciones/perf-ANTES.json`, `perf-DESPUES.json`, `perf-DESPUES-lighthouse.json`, `build-ANTES.log`, `build-DESPUES.log`. Capturas: `capturas-antes/` y `capturas-resultado/` (320/360/412 px, claro y oscuro).

## 3. Resultados ANTES / DESPUÉS

### 3.1 Lista de 527 frases, memoria e interacción (CPU ×4)

| Métrica | ANTES (`19fe7af`) | DESPUÉS (v5) |
|---|---|---|
| Filas de frases en el DOM al abrir la lista | 40 | **7** |
| Nodos del DOM al abrir la lista | 416 | **185** |
| Filas en el DOM tras recorrer la lista completa | 225 (y crecía con cada «Ver más», hasta 527) | **18** (fijo, lista virtualizada) |
| Nodos del DOM tras recorrer la lista | 1.525 | **273** |
| Heap JS antes → tras 100 interacciones | 3,58 → 4,33 MB | 3,51 → **4,26 MB** |
| Peor interacción registrada (≈ INP, 100 interacciones) | 64 ms | **24 ms** |
| Re-renderizados por segundo al grabar (medidor + cronómetro) | ~22 renders/s de todo el grabador (medidor a 15 fps + cronómetro cada 150 ms) | **0** (se pinta directo en el DOM) |
| Audio retenido en memoria por toma | Blob en estado de React + copia en el Blob de IndexedDB + `chunks` (≈ 2–3× ~90 KB) | Blob en un `ref`, `chunks` liberados en `onstop`, URL revocada al descartar/enviar (≈ 1× ~90 KB; WAV ≤ 480 KB) |

### 3.2 Peso por ruta y métricas con CPU ×4 + 3G lenta (CDP)

JS/CSS/HTML en KB gzip (brotli entre paréntesis). «Crít.» = antes del evento `load`.

| Ruta | JS ANTES | JS DESPUÉS | CSS | HTML | Peticiones | LCP (ms) | TBT (ms) | CLS | Nodos DOM |
|---|---|---|---|---|---|---|---|---|---|
| Grabar, primera visita | 104,5 (88,7) | 117,1 (100,1) | 4,9 → 6,2 | 9,9 → 10,2 | 7 → 7 | 1124 → 1132 | 95 → 87 | 0 → 0 | 50 → 62 |
| Grabar, colaborador que vuelve | 121,2 (103,7) | 126,8 (108,6) = **crít. 117,1** + diferido 9,6 | 4,9 → 6,2 | 9,9 → 10,2 | 13 → 14 | 1104* → 4996 | 65 → 130 | **0,409 → 0** | 416 → 185 |
| Admin, Inicio | 104,0 (88,3) | 104,5 (88,7) | 4,9 → 6,2 | 3,3 → 4,0 | 13 → 14 | 1100 → 1136 | 53 → 56 | 0 → 0 | 166 → 210 |
| Admin, Revisar | 107,7 (91,5) | 109,5 (93,2) | 4,9 → 6,2 | 2,6 → 2,9 | 15 → 16 | 5004 → 5052 | 49 → 49 | 0,018 → 0,026 | 274 → 285 |
| Admin, Frases | 108,2 (92,0) | 108,8 (92,6) | 4,9 → 6,2 | 2,6 → 3,1 | 14 → 15 | 8948 → 8940 | 77 → 69 | 0 → 0 | 616 → 650 |

\* El LCP «ANTES» del colaborador que vuelve era engañoso: medía la **pantalla de consentimiento que aparecía por error** (destello) antes de cambiar a la lista, de ahí el CLS de 0,409. DESPUÉS ya no hay destello: el LCP es la lista real (ver Lighthouse abajo, que lo mide igual en ambos casos y mejora).

De los ~117 KB gzip de JS crítico, **~102 KB son React 19 + Next 15 (fijos, iguales en todas las rutas)**; el código propio del grabador es ≈ 15 KB gzip. El JS subió ~13 KB en la primera visita porque ahora el grabador viaja **junto con la página** (antes se pedía después, en otro viaje de red de 400 ms en 3G, o en segundo plano). Con brotli (lo que sirve Vercel) el total crítico es **100,1 KB**.

### 3.3 Lighthouse móvil 360×740

| Página | Perfil | Rendimiento | LCP (ms) | TBT (ms) | CLS | TTI (ms) | Transferido (KB) | Accesibilidad |
|---|---|---|---|---|---|---|---|---|
| Grabar, primera visita | Slow 4G, CPU ×4 | 95 → **100** | 1899 → 1886 | 230 → **30** | 0 → 0 | 1997 → 1887 | 135,8 → 150,2 | 100 → 100 |
| Grabar, vuelve | Slow 4G, CPU ×4 | 98 → 98 | 2173 → 2126 | 135 → 113 | 0 → 0 | 2173 → 2126 | **273,5 → 158,1** | 100 → 100 |
| Admin, Inicio | Slow 4G, CPU ×4 | 100 → 100 | 1510 → 1505 | 60 → 23 | 0 → 0 | 1902 → 1715 | 136,6 → 140,0 | 95 → 95** |
| Admin, Revisar | Slow 4G, CPU ×4 | 98 → 96 | 2129 → 2173 | 130 → 193 | 0,018 → 0,026 | 2129 → 2173 | 165,9 → 170,7 | 100 → 96** |
| Grabar, primera visita | 3G lenta, CPU ×6 | 77 → **81** | 5732 → **4805** | 77 → 87 | 0 → 0 | 5732 → 6142 | 135,8 → 150,2 | 100 → 100 |
| Grabar, vuelve | 3G lenta, CPU ×6 | 67 → **72** | 7299 → **6246** | 325 → **214** | 0 → 0 | 7299 → 6246 | **273,5 → 158,1** | 100 → 100 |
| Admin, Inicio | 3G lenta, CPU ×6 | 77 → 77 | 5737 → 5747 | 76 → 83 | 0 → 0 | 5739 → 5750 | 136,1 → 140,0 | 95 → 95** |
| Admin, Revisar | 3G lenta, CPU ×6 | 73 → 71 | 7626 → 7622 | 135 → 184 | 0,018 → 0,026 | 7626 → 7622 | 165,9 → 170,4 | 100 → 96** |

\*\* Tras esta medición se corrigieron los dos fallos de contraste que señaló Lighthouse (gris secundario sobre fondo tintado y botón «Rechazar»). **Re-medido con el build final: accesibilidad 100 en `/admin`, `/admin/revisar`, `/admin/frases` y `/grabar/<token>`.** El admin hace más cosas que antes (contador de pendientes en la navegación, panel con «siguiente acción», tarjeta de revisión más completa), de ahí +2–5 KB y algo más de TBT en Revisar; sigue muy dentro del presupuesto.

### 3.4 Presupuestos definidos (`tools/perf-budgets.json`) y estado

| Presupuesto | Grabador | Admin | Estado DESPUÉS |
|---|---|---|---|
| JS crítico (gzip) | ≤ 125 KB | ≤ 150 KB | ✅ 117,1 / ≤ 109,5 |
| JS diferido (gzip) | ≤ 15 KB | ≤ 30 KB | ✅ 9,6 / 0 |
| CSS (gzip) | ≤ 12 KB | ≤ 12 KB | ✅ 6,2 |
| Fuentes web | 0 KB | 0 KB | ✅ 0 (pila del sistema) |
| LCP Lighthouse Slow 4G ×4 | ≤ 2,5 s | ≤ 3 s | ✅ 1,9–2,1 s / 1,5–2,2 s |
| TBT Lighthouse Slow 4G ×4 | ≤ 200 ms | ≤ 300 ms | ✅ ≤ 113 ms / ≤ 193 ms |
| CLS | ≤ 0,05 | ≤ 0,05 | ✅ 0 / ≤ 0,026 |
| Filas de frases en el DOM | ≤ 60 | — | ✅ 18 |

**Sobre el objetivo de «≤ ~100 KB de JS gzip»:** con Next 15 + React 19, el piso fijo del framework ya es ~102 KB gzip (≈ 87 KB brotli) en cualquier ruta, incluida una vacía. El grabador queda en **117 KB gzip / 100 KB brotli** (el formato que entrega Vercel). Bajar de 100 KB gzip exigiría cambiar de framework, lo que el encargo descarta; por eso el presupuesto se fijó en 125 KB y se documenta con honestidad.

## 4. Hallazgos de la auditoría (código, antes de cambiar nada)

1. **Recorte silencioso del banco de frases**: `/grabar/[token]/page.tsx` enviaba como máximo 500 frases (`.limit(500)`). La captura de Alex muestra exactamente «1/500»: casi seguro había más frases activas que nunca se mostraban.
2. **Destello de la pantalla de consentimiento** para quien vuelve: el servidor pintaba la bienvenida, el cliente leía `localStorage` y luego pedía el JS del grabador en otro viaje de red → CLS 0,409 y LCP de la pantalla equivocada.
3. **Lista sin virtualizar**: «Ver más» de 40 en 40 acumulaba filas sin límite (225 filas / 1.525 nodos tras recorrerla; con 527 frases, más).
4. **Búsqueda costosa**: cada tecla normalizaba (NFD + regex) las 500+ frases de nuevo.
5. **Re-renderizados masivos al grabar**: el medidor (15 fps) y el cronómetro (cada 150 ms) hacían `setState` en el componente de 1.600 líneas → todo el grabador se re-renderizaba ~22 veces por segundo en un teléfono lento.
6. **Audio en el estado de React** (`recordedBlob`) y `chunks` retenidos; el límite de grabación estaba fijo en 15.000 ms en vez de usar el del servidor.
7. **Sin respuesta a interrupciones**: llamada entrante, pantalla bloqueada, cambio de app o micrófono desconectado dejaban la grabación colgada; no se distinguían «permiso denegado», «micrófono ocupado» o «sin micrófono» (todo era «Necesitamos el micrófono»).
8. **Respaldo de códec incompleto**: si `isTypeSupported` no aceptaba ningún candidato se usaba MediaRecorder «a ciegas»; WebViews que lanzan excepción en `isTypeSupported` no estaban contemplados.
9. **Cola sin conexión — reintentos que no ocurrían**: tras un fallo con retroceso, **nada volvía a disparar el envío** hasta un evento `online`, volver a la pestaña o una grabación nueva. Sin fluctuación (jitter): muchos teléfonos al recuperar señal reintentaban a la vez.
10. **Errores permanentes tratados igual que cortes** (enlace revocado 404, datos inválidos 400): reintento cada 5 min para siempre sin avisar a la persona.
11. **Vercel Blob 409** («ya confirmada») se trataba como fallo y la grabación quedaba en la cola para siempre.
12. **Dos pestañas** podían subir la misma cola a la vez (el servidor es idempotente, pero se gastaban datos).
13. **Cuota**: solo un aviso al 80 %; si IndexedDB fallaba por espacio, el error llegaba tarde.
14. **Service worker**: caché única `vm-shell-v2` sin límite de entradas (los JS de cada versión se acumulaban para siempre), guardaba respuestas RSC internas, y sin conexión devolvía un texto plano 503.
15. **Admin**: `Revisar` solo cargaba las primeras 30 grabaciones (no había paginación aunque la API tenía cursor); `fflate` (ZIP) se cargaba al abrir Exportar aunque no se usara; la API de sesión del grabador devolvía 40 frases que el cliente no usaba.

## 5. Qué se cambió y por qué

### 5.1 JS pequeño y dividido (punto 1)
- `RecorderWorkspace.tsx` pasó de **1.625 a 626 líneas** (solo orquestación): hooks `workspace/useCapture.ts` (grabación) y `workspace/useUploadQueue.ts` (cola), pantallas `PickScreen`, `RecordScreen`, `ReviewScreen`, `FreeFormScreen`, `ThanksScreen`, iconos SVG mínimos en `workspace/icons.tsx`.
- **Carga diferida** (`next/dynamic`) de lo que no se ve al inicio: hoja «Temas» (`CategorySheet.tsx` + iconos de tema `CategoryIcon.tsx`), hoja «Estado de envíos» (`QueueSheet.tsx`), grabador WAV y reparación de duración WebM; se **precargan en reposo** para que estén en caché antes de perder la señal.
- El grabador se importa **estáticamente** en `Recorder.tsx`: llega en paralelo con la página (un viaje de red menos en 3G). La bienvenida sigue siendo HTML del servidor (LCP sin esperar al JS).
- Script en línea (< 200 B) que marca `data-returning` antes del primer pintado: quien ya aceptó ve un **esqueleto con las mismas alturas** en vez de la bienvenida → **CLS 0**.
- Admin: `fflate` solo se descarga al pulsar «Descargar ZIP» (`/admin/exportar` 10,4 → 4,4 KB propios). Páginas del admin siguen siendo *server components* con islas cliente.
- **Sin dependencias nuevas** (ni de UI, animación, estado ni virtualización).

### 5.2 Listas virtualizadas y búsqueda sin congelar (punto 2)
- `src/components/VirtualList.tsx` (~100 líneas, propio): usa el scroll de la ventana, filas de alto fijo (84 px; el texto largo se recorta con elipsis y se ve completo al abrir la frase o por lector de pantalla vía `aria-label`), `aria-setsize`/`aria-posinset`.
- Búsqueda con **índice precalculado** (`buildSearchIndex` en `promptPicker.ts`) y `useDeferredValue` (la lista se atenúa mientras se calcula).
- Admin: `Revisar` pagina por cursor con «Cargar más» (30 por página) y trae la siguiente página sola al terminar la actual; `Frases` ya paginaba de 60 en 60.

### 5.3 MediaRecorder fiable (punto 3) — `src/lib/audioCapture.ts` + `useCapture.ts`
- Códecs en orden: `audio/webm;codecs=opus` → `audio/webm` → `audio/mp4;codecs=mp4a.40.2` → `audio/mp4` → `audio/ogg;codecs=opus` → `audio/ogg` → `audio/mpeg`; si no hay `MediaRecorder`, no acepta ninguno, lanza al crearlo o `isTypeSupported` lanza → **WAV 16 kHz** (`wavRecorder.ts`). La duración del WAV se calcula por muestras reales (Web Audio arranca tarde en teléfonos lentos).
- Errores clasificados con mensajes cortos: permiso denegado, sin micrófono, **micrófono ocupado (llamada/otra app)**, navegador sin soporte, contexto inseguro, **interrupción** (pestaña oculta, `pagehide`, pista `ended` por llamada o desconexión) y tamaño máximo. La subida de archivo solo se ofrece cuando grabar es imposible.
- Límites: corte a `maxMs − 300 ms` y al 97 % de `maxBytes`; liberación garantizada de pistas, `AudioContext`, `rAF`, intervalos y URLs (al detener, al descartar y al desmontar).

### 5.4 Subidas con reintentos y cola sin conexión (punto 4) — mejoras sobre `offlineQueue.ts`
- **Guardar primero en IndexedDB y luego subir** (ya existía); **solo se borra tras `confirm` = 200**.
- Retroceso exponencial **con fluctuación** (50–100 % del retardo) — `computeRetryDelayWithJitter`.
- **Errores permanentes** (`isPermanentUploadError`): se marcan `needs_attention`, se reintentan cada hora y **nunca se borran**; la hoja de estado lo explica sin jerga.
- **409 de Vercel Blob** = ya confirmada → se pasa a confirmar (idempotente) y se limpia.
- **Temporizador de reintento** según el próximo `next_retry_at` + disparadores `online`, visibilidad, mensaje del SW por **Background Sync** (`vm-upload`, si existe; no se depende de él) y «Enviar ahora».
- **Bloqueo entre pestañas** con Web Locks (si existe).
- **Cuota**: `hasRoomFor()` exige 3× el tamaño + 2 MB libres antes de guardar (aviso claro si falta); `navigator.storage.persist()` al abrir.
- Subida **reanudable**: el almacenamiento actual (PUT firmado a R2 o `upload-blob` de Vercel) no admite partes; con audios ≤ 750 KB se usa **reintento completo idempotente con el mismo `client_uuid` y la misma clave**, que el servidor ya deduplica.
- Indicador discreto: píldora «N grabaciones por enviar» / «Sin señal · N guardadas en el teléfono» / «Enviando 1 de 3…».
- API: `GET /api/contribute/session?fields=done` (aditivo, compatible) devuelve solo las frases hechas.

### 5.5 Service worker v3 (punto 5) — `public/sw.js`
- Cachés con versión (`vm-static-v3`, `vm-pages-v3`); al activar se borran las de otras versiones.
- Estáticos con hash: caché primero, **máx. 120 entradas** (se recortan las más antiguas).
- `/grabar/<token>`: red primero con tiempo límite (9 s) y copia para abrir sin conexión; 404/410 borra la copia; **máx. 3 enlaces**; clave sin parámetros; página «Sin conexión» clara si no hay copia.
- **Nunca** guarda `/api/*`, `/admin*`, otros dominios (R2/Blob), peticiones que no sean GET, con `Range` (audio) ni navegaciones RSC. La caché es local del teléfono (no compartida).
- Actualización segura: la página siempre se pide primero a la red; los archivos viejos siguen en caché mientras haya una pestaña abierta que los use.

### 5.6 Poca memoria (punto 6)
Blob en `ref`; un solo `<audio>` que suelta su búfer al desmontar; URLs revocadas; medidor/cronómetro/barra de reproducción pintados por `ref` (sin re-render); componentes `memo` y claves estables; **0 KB de fuentes web**, 0 imágenes (SVG en línea); sin `backdrop-filter` en móvil; animaciones solo con `transform`/`opacity` y desactivadas con `prefers-reduced-motion` o modo ligero (`data-lite`).

### 5.7 Presupuestos verificados (punto 7)
`npm run perf` (con un servidor levantado; `PERF_BASE_URL`, `LIGHTHOUSE_DIR` opcional, `--strict` para salir con error si se supera un presupuesto).

### 5.8 Conservado y comprobado (punto 8)
Consentimiento (misma clave `vm_contrib_v1_<token>` y misma API), privacidad (Privacidad ahora es sección propia del admin), cola previa (las claves de IndexedDB no cambian; la migración `v1→v2` sigue), enlaces existentes (el token `tkn_FVE34YQ7UNQG` no se toca; la ruta y la validación son las mismas), navegación por categorías de `19fe7af` (barra fija en todos los pasos + hoja «Temas» + bloqueo al grabar) y **Saltar** (botón grande en la pantalla de grabación). Accesibilidad: foco visible, etiquetas, objetivos táctiles ≥ 44 px (verificado en e2e), contraste AA.

## 6. Qué prueba cubre cada garantía

| Garantía | Prueba |
|---|---|
| No se pierde una grabación si se corta en cualquier paso (upload-url, PUT, confirm) | `tests/unit/offlineQueueV5.test.ts` «corte en cada paso…» |
| Solo se borra tras confirmar el servidor | `offlineQueue.test.ts` + `offlineQueueV5.test.ts` |
| Error permanente: se marca pero no se borra | `offlineQueueV5.test.ts` |
| 409 ya confirmada no queda atascada | `offlineQueueV5.test.ts` |
| Recuperación tras cerrar el navegador | `offlineQueueV5.test.ts` (persistencia) + e2e «cola: error del servidor → reintento; sobrevive a recargar; se envía una sola vez» |
| Retroceso con fluctuación y sin martillear | `offlineQueueV5.test.ts` |
| Aviso de falta de espacio sin dejar basura | `offlineQueueV5.test.ts` |
| Grabar y enviar sin señal → sincroniza al volver | e2e `portal.spec.ts` «offline → online» |
| Respaldo de códec (WebM/MP4/Ogg/WAV y WebView que lanza) | `tests/unit/audioCapture.test.ts` + e2e «sin MediaRecorder graba en WAV y se envía» |
| Permiso denegado → mensaje claro + subir audio | `audioCapture.test.ts` + e2e «micrófono denegado» |
| Lista virtualizada (≤ 30 filas montadas con 520 frases) y búsqueda | `audioCapture.test.ts` (`computeRange`) + e2e «lista virtualizada» |
| Chips con nombre completo a 320/360/412 px, sin desbordes, objetivos ≥ 40–44 px | e2e «chips de tema con el nombre completo» |
| Categorías siempre accesibles, cambio desde grabar, Saltar, bloqueo al grabar | e2e `portal.spec.ts` «v5: categorías visibles…» |
| Sin destello de bienvenida y SW activo | e2e «colaborador que vuelve» |
| Admin: 6 secciones, Privacidad propia, Revisar con un filtro y teclado, barra móvil | e2e «admin: navegación…» + e2e previas de exportación y edición de frases |

## 7. Resultados de verificación
`npm run typecheck` ✅ · `npm run lint` ✅ · `npm test` ✅ 73/73 · `npm run test:e2e` ✅ 15/15 (8 previas + 7 nuevas) · `npm run build` ✅ · Lighthouse accesibilidad 100 en las 4 páginas medidas.

## 8. Limitaciones (con honestidad)
- **No hay teléfono real**: todo es emulación (CPU ×4/×6, red 3G por CDP y Lighthouse simulado). Faltan pruebas manuales en Android 8.1/11 Go, iPhone (Safari graba `audio/mp4`), llamada entrante real y bloqueo de pantalla real.
- La memoria del audio nativo (búferes de `MediaRecorder`, Blobs) **no aparece en el heap de JS**; la cifra de «audio retenido» de §3.1 es un cálculo a partir del código, no una medición.
- El micrófono de prueba de Chromium es un tono sintético; no mide calidad de audio.
- Background Sync solo existe en Chrome Android y únicamente avisa a una pestaña abierta (no sube con la app cerrada).
- No se midió con datos reales de producción (prohibido conectar a Neon); el mock imita las consultas.
- El LCP de `/admin/frases` y `/admin/revisar` en 3G (5–9 s) depende de bajar la lista completa de frases / la página de grabaciones por `fetch`; está dentro del uso esperado (escritorio o buena señal) pero se deja como recomendación.

## 9. Recomendaciones pendientes
1. Probar en 2–3 teléfonos reales (Android Go + iPhone) con el checklist de `tests/CHECKLIST.md`.
2. `/admin/frases`: paginar también la API (`limit`/`cursor`) y enviar la primera página desde el servidor.
3. Activar *Skew Protection* de Vercel (o equivalente) para que pestañas abiertas durante un despliegue sigan encontrando sus archivos.
4. Si algún día se pasa a almacenamiento con subida por partes (p. ej. multipart de R2), `uploadSingleRecording` ya está aislado para cambiarlo.
5. Cuando haya más de ~3.000 frases activas, mover el banco de frases a una petición propia cacheable en vez de incrustarlo en el HTML.
