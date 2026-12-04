import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(10, "DATABASE_URL es obligatoria"),
  R2_ACCOUNT_ID: z.string().min(4, "R2_ACCOUNT_ID es obligatoria"),
  R2_ACCESS_KEY_ID: z.string().min(4, "R2_ACCESS_KEY_ID es obligatoria"),
  R2_SECRET_ACCESS_KEY: z.string().min(8, "R2_SECRET_ACCESS_KEY es obligatoria"),
  R2_BUCKET: z.string().min(1, "R2_BUCKET es obligatoria"),
  R2_ENDPOINT: z.string().url("R2_ENDPOINT debe ser una URL válida"),
  APP_ORIGIN: z.string().url("APP_ORIGIN debe ser una URL válida"),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET debe tener al menos 32 caracteres"),
  RATE_LIMIT_SALT: z
    .string()
    .min(32, "RATE_LIMIT_SALT debe tener al menos 32 caracteres"),
  TOTP_ENCRYPTION_KEY: z.string().min(32).optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Configuración de entorno inválida: ${missing}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}
