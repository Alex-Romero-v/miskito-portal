# Encargo para Antigravity: compilar y probar el portal miskito (collector-web)

Eres el agente de Antigravity. Trabaja solo en /workspace/proyecto-miskito/collector-web. Es una app Next.js 15 que generó Gemini y que todavía no se ha compilado nunca. Tu objetivo es dejarla compilando y con las pruebas en verde, corrigiendo los errores que encuentres, y escribir un informe.

## Reglas
- No despliegues en Vercel ni crees cuentas, bases de datos ni buckets reales. No gastes dinero.
- Nunca leas, imprimas ni subas secretos. Crea .env.local solo con valores de prueba falsos, partiendo de .env.example.
- No toques nada fuera de esta carpeta. No hagas push. No mates procesos ajenos (nada de pkill).
- Haz cambios mínimos y explica cada uno. Conserva el diseño minimalista estilo Apple (guía en /workspace/proyecto-miskito/guia_diseno_estilo_apple.md) y la especificación (/workspace/proyecto-miskito/prompt_gemini_portal_vercel.txt).

## Pasos
1. `npm install`. Haz `git init` y un commit inicial para que los cambios queden visibles.
2. `npm run typecheck`, `npm run lint` y `npm run build`. Corrige hasta que los tres pasen.
3. `npm test` (Vitest). Corrige hasta que pase.
4. Pruebas E2E con Playwright (`npx playwright install chromium` si hace falta). Si necesitan una base de datos o R2, simula esas dependencias (con mocks o una Postgres local si está disponible), o documenta exactamente qué no se pudo probar.
5. Mide el JS comprimido (gzip) de /grabar/[token] y del panel /admin, frente al tope de 70 KB de JS y 10 KB de CSS. Comprueba que las animaciones usen solo transform y opacity, y que se respete prefers-reduced-motion.
6. Revisa la seguridad básica: que cada ruta de /admin exija sesión, que no se guarden la IP ni el user-agent, que la purga pida escribir «ELIMINAR» y que el límite de envíos funcione.
7. Captura pantallas en un viewport móvil de 360x740: bienvenida y consentimiento, grabar, cola sin conexión, gracias, login del administrador, revisar, frases, enlaces y exportar. Guárdalas en informe/capturas/.

## Entrega
Escribe /workspace/proyecto-miskito/collector-web/informe/INFORME_ANTIGRAVITY.md con:
- el resultado de cada paso;
- los errores encontrados y cómo los corregiste, con los commits;
- los tamaños medidos;
- lo que no se pudo probar y por qué;
- los riesgos que quedan para el despliegue real.
