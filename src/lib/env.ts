import { z } from "zod";
import type { StorageProvider } from "./schema";

const dbEnvSchema = z.object({
  DATABASE_URL: z.string().min(10, "DATABASE_URL es obligatoria"),
});

const authEnvSchema = z.object({
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET debe tener al menos 32 caracteres"),
  RATE_LIMIT_SALT: z
    .string()
    .min(32, "RATE_LIMIT_SALT debe tener al menos 32 caracteres"),
  TOTP_ENCRYPTION_KEY: z.string().min(32).optional(),
});

const r2EnvSchema = z.object({
  R2_ACCOUNT_ID: z.string().min(4, "R2_ACCOUNT_ID es obligatoria"),
  R2_ACCESS_KEY_ID: z.string().min(4, "R2_ACCESS_KEY_ID es obligatoria"),
  R2_SECRET_ACCESS_KEY: z.string().min(8, "R2_SECRET_ACCESS_KEY es obligatoria"),
  R2_BUCKET: z.string().min(1, "R2_BUCKET es obligatoria"),
  R2_ENDPOINT: z.string().url("R2_ENDPOINT debe ser una URL válida"),
});

const vercelBlobEnvSchema = z.object({
  BLOB_READ_WRITE_TOKEN: z
    .string()
    .min(10, "BLOB_READ_WRITE_TOKEN es obligatoria para STORAGE_PROVIDER=vercel_blob"),
});

export type DbEnv = z.infer<typeof dbEnvSchema>;
export type AuthEnv = z.infer<typeof authEnvSchema>;
export type R2StorageEnv = { provider: "r2" } & z.infer<typeof r2EnvSchema>;
export type VercelBlobStorageEnv = {
  provider: "vercel_blob";
} & z.infer<typeof vercelBlobEnvSchema>;
export type StorageEnv = R2StorageEnv | VercelBlobStorageEnv;

export function getDbEnv(): DbEnv {
  const parsed = dbEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Base de datos no configurada: ${missing}`);
  }
  return parsed.data;
}

export function getAuthEnv(): AuthEnv {
  const parsed = authEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Secretos de autenticación no configurados: ${missing}`);
  }
  return parsed.data;
}

export function detectStorageProvider(): StorageProvider {
  const explicit = process.env.STORAGE_PROVIDER?.trim().toLowerCase();
  if (explicit === "vercel_blob") return "vercel_blob";
  if (explicit === "r2") return "r2";
  // Auto-detección: si solo hay BLOB_READ_WRITE_TOKEN y no hay R2_BUCKET, usa vercel_blob
  if (process.env.BLOB_READ_WRITE_TOKEN && !process.env.R2_BUCKET) {
    return "vercel_blob";
  }
  return "r2";
}

export function getStorageEnv(forcedProvider?: StorageProvider): StorageEnv {
  const provider = forcedProvider ?? detectStorageProvider();
  if (provider === "vercel_blob") {
    const parsed = vercelBlobEnvSchema.safeParse(process.env);
    if (!parsed.success) {
      const missing = parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
      throw new Error(`Almacenamiento Vercel Blob no configurado: ${missing}`);
    }
    return { provider: "vercel_blob", ...parsed.data };
  }

  const parsed = r2EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Almacenamiento Cloudflare R2 no configurado: ${missing}`);
  }
  return { provider: "r2", ...parsed.data };
}

export function getEnv() {
  return {
    ...getDbEnv(),
    ...getAuthEnv(),
    APP_ORIGIN: process.env.APP_ORIGIN ?? "",
    STORAGE_PROVIDER: detectStorageProvider(),
  };
}

export function getHealthStatus() {
  const dbOk = dbEnvSchema.safeParse(process.env).success;
  const authOk = authEnvSchema.safeParse(process.env).success;
  const provider = detectStorageProvider();
  const storageOk =
    provider === "vercel_blob"
      ? vercelBlobEnvSchema.safeParse(process.env).success
      : r2EnvSchema.safeParse(process.env).success;

  return {
    db_configured: dbOk,
    auth_configured: authOk,
    storage_configured: storageOk,
    storage_provider: provider,
  };
}
