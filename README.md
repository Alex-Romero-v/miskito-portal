# Voz Miskito — Portal privado de recopilación de voz

Aplicación Next.js (App Router) diseñada para recopilar audios en miskito desde teléfonos Android de bajos recursos en redes 2G/3G inestables, con privacidad biométrica estricta y panel de administración.

## 1. Requisitos previos
- Node.js 20 o 22
- `pnpm` (`corepack enable`)
- Cuenta en Neon (o Supabase) para PostgreSQL
- Cuenta en Cloudflare R2
- Cuenta en Vercel

## 2. Base de datos (Neon o Supabase)
1. Crea un proyecto PostgreSQL en Neon (o Supabase) en la región más cercana a tus usuarios.
2. Copia la cadena de conexión con pool (`DATABASE_URL`, con `?sslmode=require`).

## 3. Bucket privado en Cloudflare R2
1. En Cloudflare R2, crea un bucket **privado** (no actives acceso público ni dominio personalizado público).
2. Crea un API Token de R2 con permisos **Object Read & Write** restringido **únicamente** a ese bucket.
3. En la configuración CORS del bucket, aplica el archivo `tools/r2-cors.json` reemplazando `<APP_ORIGIN>` por tu dominio real de Vercel (por ejemplo `https://tu-portal.vercel.app`).
4. **Regla de ciclo de vida (recomendada):**
   - Crea una regla para abortar cargas multiparte incompletas tras 1 día.
   - Opcionalmente, crea una regla para eliminar el prefijo `raw_mi/` tras N días (por ejemplo 30 días) como red de seguridad biométrica. **Riesgo:** si el Sistema C no ha anonimizado un lote antes de esos N días, el crudo se borrará automáticamente.

## 4. Generar secretos y configurar entorno local
Genera secretos aleatorios de 32 bytes con:
```bash
openssl rand -base64 32

```

Copia `.env.example` a `.env.local` y rellena cada marcador. **Nunca subas `.env.local` al repositorio.**

## 5. Instalación, migración y usuario administrador

```bash
pnpm install
pnpm db:migrate
pnpm seed:admin

```

Para probar con frases de relleno (marcadas «EJEMPLO — NO USAR»):

```bash
pnpm seed:prompts

```

## 6. Despliegue en Vercel

1. Importa el repositorio en Vercel (Framework: Next.js).
2. Elige la región de funciones más cercana a tu base de datos PostgreSQL.
3. Carga todas las variables de `.env.example` **excepto** `ADMIN_BOOTSTRAP_EMAIL` y `ADMIN_BOOTSTRAP_PASSWORD` (esas solo se usan en tu computador).
4. Despliega y verifica que `GET https://<TU_DOMINIO>/api/health` responda `{"status":"ok"}`.

## 7. Primer uso

1. Entra a `/admin/login` con el correo y contraseña creados con `pnpm seed:admin`.
2. Ve a **Frases** e importa tu archivo CSV real (o `tools/prompts.sample.csv` solo para pruebas).
3. Ve a **Enlaces**, crea un enlace de invitación y ábrelo en un teléfono Android.

## 8. Operación, seguridad y límites de Vercel

* **Límite de cuerpo en Vercel (4,5 MB):** los audios nunca pasan por las funciones de Vercel; el teléfono sube el archivo directo a R2 usando una Presigned PUT URL con `Content-Type` y `Content-Length` firmados.
* **Si se filtra un enlace:** ve a `/admin/enlaces` y pulsa **Revocar**. El acceso se bloquea al instante (404).
* **Rotación de `SESSION_SECRET`:** cambia el valor en Vercel y redespliega; todas las sesiones de administrador activas se invalidarán de inmediato.
* **Copias de seguridad:** activa respaldos automáticos diarios en Neon/Supabase.
