import crypto from "node:crypto";
import { AwsClient } from "aws4fetch";
import { detectStorageProvider, getAuthEnv, getStorageEnv } from "./env";
import type { StorageProvider } from "./schema";

const VERCEL_BLOB_API_BASE = "https://blob.vercel-storage.com";
const VERCEL_BLOB_API_VERSION = "7";

let r2Client: AwsClient | null = null;
let r2KeyId: string | null = null;

export function getActiveStorageProvider(): StorageProvider {
  return detectStorageProvider();
}

/**
 * Valida que una URL de Vercel Blob pertenezca exclusivamente a dominios
 * oficiales HTTPS de Vercel Blob para evitar SSRF y filtración del token.
 */
export function isTrustedVercelBlobUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "blob.vercel-storage.com" ||
      host.endsWith(".blob.vercel-storage.com")
    );
  } catch {
    return false;
  }
}

/**
 * Sanea un segmento de nombre de archivo (p. ej. prompt_id o anon_code)
 * para prevenir path traversal / Zip Slip al construir rutas de exportación.
 */
export function sanitizeFilenameSegment(raw: string | null | undefined, fallback = "item"): string {
  const cleaned = (raw ?? "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 64);
  return cleaned || fallback;
}

function getR2Client(): { client: AwsClient; bucket: string; endpoint: string } {
  const env = getStorageEnv("r2");
  if (env.provider !== "r2") {
    throw new Error("Se esperaba proveedor R2");
  }
  if (!r2Client || r2KeyId !== env.R2_ACCESS_KEY_ID) {
    r2Client = new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      service: "s3",
      region: "auto",
    });
    r2KeyId = env.R2_ACCESS_KEY_ID;
  }
  return {
    client: r2Client,
    bucket: env.R2_BUCKET,
    endpoint: env.R2_ENDPOINT,
  };
}

function buildR2ObjectUrl(key: string): string {
  const { bucket, endpoint } = getR2Client();
  const base = endpoint.replace(/\/+$/, "");
  const encodedKey = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${base}/${encodeURIComponent(bucket)}/${encodedKey}`;
}

export function buildRawKey(
  clientUuid: string,
  mime: string,
  now = new Date()
): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const ext = mimeToExtension(mime);
  return `raw_mi/${year}/${month}/${clientUuid}.${ext}`;
}

export function mimeToExtension(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase();
  switch (base) {
    case "audio/webm":
      return "webm";
    case "audio/mp4":
    case "audio/x-m4a":
      return "m4a";
    case "audio/ogg":
      return "ogg";
    case "audio/mpeg":
      return "mp3";
    case "audio/wav":
    case "audio/x-wav":
    case "audio/wave":
      return "wav";
    default:
      return "bin";
  }
}

export function signBlobUploadParams(params: {
  key: string;
  contentType: string;
  contentLength: number;
  clientUuid: string;
  expiresEpochSec: number;
}): string {
  const secret = getAuthEnv().SESSION_SECRET;
  const payload = `${params.key}|${params.contentType}|${params.contentLength}|${params.clientUuid}|${params.expiresEpochSec}`;
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

export function verifyBlobUploadSignature(params: {
  key: string;
  contentType: string;
  contentLength: number;
  clientUuid: string;
  expiresEpochSec: number;
  signature: string;
}): boolean {
  if (!Number.isFinite(params.expiresEpochSec)) return false;
  if (Date.now() > params.expiresEpochSec * 1000) return false;
  const expected = signBlobUploadParams(params);
  const bufA = Buffer.from(expected);
  const bufB = Buffer.from(params.signature);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function presignPutObject(params: {
  key: string;
  contentType: string;
  contentLength: number;
  clientUuid?: string;
  expiresInSeconds?: number;
}): Promise<{ url: string; expiresAt: string; provider: StorageProvider }> {
  const ttl = params.expiresInSeconds ?? 300;
  const provider = getActiveStorageProvider();

  if (provider === "vercel_blob") {
    // Asegura que BLOB_READ_WRITE_TOKEN exista antes de emitir URL de subida
    getStorageEnv("vercel_blob");
    const expSec = Math.floor(Date.now() / 1000) + ttl;
    const clientUuid = params.clientUuid ?? "";
    const sig = signBlobUploadParams({
      key: params.key,
      contentType: params.contentType,
      contentLength: params.contentLength,
      clientUuid,
      expiresEpochSec: expSec,
    });
    const qs = new URLSearchParams({
      key: params.key,
      ct: params.contentType,
      len: String(params.contentLength),
      cid: clientUuid,
      exp: String(expSec),
      sig,
    });
    return {
      url: `/api/contribute/upload-blob?${qs.toString()}`,
      expiresAt: new Date(expSec * 1000).toISOString(),
      provider: "vercel_blob",
    };
  }

  const url = new URL(buildR2ObjectUrl(params.key));
  url.searchParams.set("X-Amz-Expires", String(ttl));

  const signed = await getR2Client().client.sign(url.toString(), {
    method: "PUT",
    headers: {
      "Content-Type": params.contentType,
      "Content-Length": String(params.contentLength),
    },
    aws: { signQuery: true },
  });

  return {
    url: signed.url,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    provider: "r2",
  };
}

export async function putVercelBlobObject(params: {
  key: string;
  body: Uint8Array;
  contentType: string;
}): Promise<{ url: string; pathname: string }> {
  const env = getStorageEnv("vercel_blob");
  if (env.provider !== "vercel_blob") {
    throw new Error("Se esperaba proveedor vercel_blob");
  }
  const encodedKey = params.key
    .split("/")
    .map((s) => encodeURIComponent(s))
    .join("/");

  const res = await fetch(`${VERCEL_BLOB_API_BASE}/${encodedKey}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${env.BLOB_READ_WRITE_TOKEN}`,
      "x-api-version": VERCEL_BLOB_API_VERSION,
      "x-add-random-suffix": "0",
      "x-content-type": params.contentType,
      "Content-Type": params.contentType,
    },
    body: Buffer.from(params.body),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Error al subir a Vercel Blob (${res.status}): ${detail.slice(0, 160)}`);
  }

  const data = (await res.json()) as { url: string; pathname: string };
  if (!isTrustedVercelBlobUrl(data.url)) {
    throw new Error("Respuesta inesperada de Vercel Blob (URL fuera de dominio confiable)");
  }
  return { url: data.url, pathname: data.pathname };
}

export async function presignGetObject(params: {
  key: string;
  provider?: StorageProvider;
  blobUrl?: string | null;
  expiresInSeconds?: number;
}): Promise<{ url: string; expiresAt: string }> {
  const ttl = params.expiresInSeconds ?? 600;
  const provider = params.provider ?? getActiveStorageProvider();

  if (provider === "vercel_blob") {
    if (!params.blobUrl || !isTrustedVercelBlobUrl(params.blobUrl)) {
      throw new Error("URL de Vercel Blob faltante o no confiable");
    }
    return {
      url: params.blobUrl,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }

  const url = new URL(buildR2ObjectUrl(params.key));
  url.searchParams.set("X-Amz-Expires", String(ttl));

  const signed = await getR2Client().client.sign(url.toString(), {
    method: "GET",
    aws: { signQuery: true },
  });

  return {
    url: signed.url,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

export async function headObject(
  key: string,
  opts?: { provider?: StorageProvider; blobUrl?: string | null }
): Promise<{
  exists: boolean;
  contentLength: number | null;
  contentType: string | null;
}> {
  const provider = opts?.provider ?? getActiveStorageProvider();

  if (provider === "vercel_blob") {
    const env = getStorageEnv("vercel_blob");
    if (env.provider !== "vercel_blob") {
      throw new Error("Se esperaba proveedor vercel_blob");
    }
    if (!opts?.blobUrl || !isTrustedVercelBlobUrl(opts.blobUrl)) {
      return { exists: false, contentLength: null, contentType: null };
    }
    const res = await fetch(opts.blobUrl, {
      method: "HEAD",
      headers: { Authorization: `Bearer ${env.BLOB_READ_WRITE_TOKEN}` },
    });
    if (res.status === 404) {
      return { exists: false, contentLength: null, contentType: null };
    }
    if (!res.ok) {
      throw new Error(`Error al consultar objeto en Vercel Blob (${res.status})`);
    }
    const lenHeader = res.headers.get("content-length");
    const contentLength = lenHeader ? Number.parseInt(lenHeader, 10) : null;
    return {
      exists: true,
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      contentType: res.headers.get("content-type"),
    };
  }

  const res = await getR2Client().client.fetch(buildR2ObjectUrl(key), {
    method: "HEAD",
  });
  if (res.status === 404) {
    return { exists: false, contentLength: null, contentType: null };
  }
  if (!res.ok) {
    throw new Error(`Error al consultar objeto en R2 (${res.status})`);
  }
  const lenHeader = res.headers.get("content-length");
  const contentLength = lenHeader ? Number.parseInt(lenHeader, 10) : null;
  return {
    exists: true,
    contentLength: Number.isFinite(contentLength) ? contentLength : null,
    contentType: res.headers.get("content-type"),
  };
}

export async function getObjectBytes(
  key: string,
  opts?: { provider?: StorageProvider; blobUrl?: string | null }
): Promise<Uint8Array> {
  const provider = opts?.provider ?? getActiveStorageProvider();

  if (provider === "vercel_blob") {
    const env = getStorageEnv("vercel_blob");
    if (env.provider !== "vercel_blob") {
      throw new Error("Se esperaba proveedor vercel_blob");
    }
    if (!opts?.blobUrl || !isTrustedVercelBlobUrl(opts.blobUrl)) {
      throw new Error("URL de Vercel Blob faltante o no confiable");
    }
    const res = await fetch(opts.blobUrl, {
      method: "GET",
      headers: { Authorization: `Bearer ${env.BLOB_READ_WRITE_TOKEN}` },
    });
    if (!res.ok) {
      throw new Error(`Error al descargar objeto de Vercel Blob (${res.status})`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  const res = await getR2Client().client.fetch(buildR2ObjectUrl(key), {
    method: "GET",
  });
  if (!res.ok) {
    throw new Error(`Error al descargar objeto de R2 (${res.status})`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function deleteObject(
  key: string,
  opts?: { provider?: StorageProvider; blobUrl?: string | null }
): Promise<void> {
  const provider = opts?.provider ?? getActiveStorageProvider();

  if (provider === "vercel_blob") {
    const env = getStorageEnv("vercel_blob");
    if (env.provider !== "vercel_blob") {
      throw new Error("Se esperaba proveedor vercel_blob");
    }
    if (!opts?.blobUrl || !isTrustedVercelBlobUrl(opts.blobUrl)) return;
    const res = await fetch(`${VERCEL_BLOB_API_BASE}/delete`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.BLOB_READ_WRITE_TOKEN}`,
        "x-api-version": VERCEL_BLOB_API_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ urls: [opts.blobUrl] }),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Error al eliminar objeto en Vercel Blob (${res.status})`);
    }
    return;
  }

  const res = await getR2Client().client.fetch(buildR2ObjectUrl(key), {
    method: "DELETE",
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Error al eliminar objeto en R2 (${res.status})`);
  }
}
