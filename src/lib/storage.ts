import { AwsClient } from "aws4fetch";
import { getEnv } from "./env";

let r2Client: AwsClient | null = null;

function getR2Client(): AwsClient {
  if (!r2Client) {
    const env = getEnv();
    r2Client = new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      service: "s3",
      region: "auto",
    });
  }
  return r2Client;
}

function buildObjectUrl(key: string): string {
  const env = getEnv();
  const base = env.R2_ENDPOINT.replace(/\/+$/, "");
  const encodedKey = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${base}/${encodeURIComponent(env.R2_BUCKET)}/${encodedKey}`;
}

export function buildRawKey(clientUuid: string, mime: string, now = new Date()): string {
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
      return "wav";
    default:
      return "bin";
  }
}

export async function presignPutObject(params: {
  key: string;
  contentType: string;
  contentLength: number;
  expiresInSeconds?: number;
}): Promise<{ url: string; expiresAt: string }> {
  const ttl = params.expiresInSeconds ?? 300;
  const url = new URL(buildObjectUrl(params.key));
  url.searchParams.set("X-Amz-Expires", String(ttl));

  const signed = await getR2Client().sign(url.toString(), {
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
  };
}

export async function presignGetObject(params: {
  key: string;
  expiresInSeconds?: number;
}): Promise<{ url: string; expiresAt: string }> {
  const ttl = params.expiresInSeconds ?? 600;
  const url = new URL(buildObjectUrl(params.key));
  url.searchParams.set("X-Amz-Expires", String(ttl));

  const signed = await getR2Client().sign(url.toString(), {
    method: "GET",
    aws: { signQuery: true },
  });

  return {
    url: signed.url,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

export async function headObject(
  key: string
): Promise<{ exists: boolean; contentLength: number | null; contentType: string | null }> {
  const res = await getR2Client().fetch(buildObjectUrl(key), {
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

export async function getObjectBytes(key: string): Promise<Uint8Array> {
  const res = await getR2Client().fetch(buildObjectUrl(key), {
    method: "GET",
  });
  if (!res.ok) {
    throw new Error(`Error al descargar objeto de R2 (${res.status})`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function deleteObject(key: string): Promise<void> {
  const res = await getR2Client().fetch(buildObjectUrl(key), {
    method: "DELETE",
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Error al eliminar objeto en R2 (${res.status})`);
  }
}
