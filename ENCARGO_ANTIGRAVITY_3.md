# Encargo 3: desplegar el portal en Vercel (prueba)

El repo privado ya existe y tiene la rama main subida: https://github.com/Alex-Romero-v/miskito-portal (remoto origin de esta carpeta).

1. Haz commit de lo pendiente (ENCARGO_*.md) y git push a origin main. Nunca subas .env*, credenciales ni node_modules.
2. Vercel CLI: `npx vercel@latest login` (flujo de dispositivo; la cuenta de Vercel de Alex ya está abierta en el navegador de esta computadora; si pide confirmar en el navegador, se aprobará). Luego `npx vercel link` creando el proyecto «miskito-portal» y, si se puede, conéctalo al repo de GitHub.
3. Lee .env.example y src/ para saber qué variables exige la app. Genera tú los secretos aleatorios (sesión/JWT, etc.) con openssl y cárgalos con `vercel env add` en production y preview, sin imprimirlos.
4. Base de datos: si Vercel permite crear una Postgres Neon GRATIS (plan Free, sin tarjeta ni upgrade), créala, carga DATABASE_URL, corre las migraciones de Drizzle y el seed. Guarda el usuario y contraseña admin de prueba en collector-web/.credenciales_prueba.txt (chmod 600, fuera de git) y no los escribas en el chat ni en el informe.
5. Almacenamiento R2: si no hay credenciales, usa el modo mock/alternativo que tenga la app; si no existe, despliega igual y anota qué falla.
6. `npx vercel --prod`. Verifica con curl que la portada da 200 y que /admin carga.

PROHIBIDO: pagar, aceptar planes de pago, trials o upgrades; mostrar secretos; pkill. Textos visibles sin «MINED» ni «Nicaragua».

Informe: sección «Encargo 3» al final de informe/INFORME_ANTIGRAVITY.md con URL de producción, qué funciona y qué no, y qué tendría que aportar Alex (p. ej. cuenta R2).
