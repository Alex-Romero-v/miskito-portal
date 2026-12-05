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
