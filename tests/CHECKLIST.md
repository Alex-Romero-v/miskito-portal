# Checklist de verificación — Portal Voz Miskito

## Pruebas unitarias (Vitest)
- [ ] `offlineQueue`: encolado idempotente, backoff exponencial y borrado solo tras `confirm`.
- [ ] `webmDuration`: inyección de elemento EBML `Duration` en WebM sin duración.
- [ ] `validate`: validación de MIME, límite de 750 KB, límite de 15,5 s y generación de `VOZ-xxx`.
- [ ] `rateLimit`: clave HMAC con sal sin almacenar IP en claro.
- [ ] `auth`: hash bcrypt, firma/verificación JWT HS256 y comparación en tiempo constante.

## API y seguridad
- [ ] Sin cookie, todas las rutas `/api/admin/*` responden `401` y `/admin/*` redirige a `/admin/login`.
- [ ] Enlace revocado, inexistente o expirado devuelve `404` uniforme.
- [ ] Reintentar `POST /api/contribute/confirm` con el mismo `client_uuid` devuelve `200` sin duplicados.
- [ ] `POST /api/contribute/upload-url` rechaza MIME no permitido, `bytes > 768000` y `ms > 15500`.
- [ ] PUT directo a R2 con tamaño distinto al firmado es rechazado por R2.
- [ ] URL de R2 sin firma devuelve `403`.
- [ ] Base de datos y logs no contienen IP, user-agent ni tokens en claro.
- [ ] Purga física solo borra `status = 'anonymized'`, pone `raw_mi_key = NULL` y registra `raw_purged_at`.
- [ ] Cabeceras de seguridad y CSP presentes (`curl -I`).
- [ ] Rate limit activo en login (5/15 min) y `upload-url` (30/10 min).

## E2E (Playwright)
- [ ] Flujo completo de colaborador en viewport 360×640 (consentimiento → grabar → escuchar → enviar → gracias).
- [ ] Modo offline: grabar sin red, recargar página, restaurar red y confirmar subida automática.
- [ ] Throttling `Slow 3G` con corte a mitad de subida y recuperación idempotente.
- [ ] Flujo de admin: login → revisar → aprobar → exportar → marcar anonimizadas → purgar.

## Rendimiento (móvil, 4× CPU + Slow 3G)
- [ ] JS total ≤ 70 KB comprimido y CSS ≤ 10 KB comprimido en `/grabar/[token]` (verificar en salida de `next build`).
- [ ] Lighthouse móvil: Rendimiento ≥ 90, Accesibilidad ≥ 95, LCP ≤ 2,5 s, CLS < 0,05, TBT < 200 ms.
- [ ] Animaciones solo con `transform` y `opacity`.
- [ ] `data-lite` se activa con `deviceMemory <= 2` y desactiva animaciones y blur.

## Accesibilidad
- [ ] Navegación por teclado en admin (Espacio, A, R, J, K).
- [ ] Anuncios con `aria-live` en estados de grabación y envío.
- [ ] Contraste AA, `prefers-reduced-motion` y zoom de texto al 200 %.

## Dispositivos reales (manual)
- [ ] Android 8.1 Go con Chrome antiguo.
- [ ] Android 11 Go.
- [ ] iPhone con Safari (`audio/mp4`).
- [ ] Negar permiso de micrófono y usar subida de archivo alternativa.
- [ ] Llamada entrante, cambio de app y bloqueo de pantalla durante la grabación.
