import { beforeAll, describe, expect, it } from "vitest";
import { detectStorageProvider } from "@/lib/env";
import {
  buildRawKey,
  isTrustedVercelBlobUrl,
  mimeToExtension,
  sanitizeFilenameSegment,
  signBlobUploadParams,
  verifyBlobUploadSignature,
} from "@/lib/storage";

beforeAll(() => {
  process.env.SESSION_SECRET = "s".repeat(40);
  process.env.RATE_LIMIT_SALT = "r".repeat(40);
});

describe("storage dual (R2 / Vercel Blob)", () => {
  it("detecta el proveedor por STORAGE_PROVIDER o variables presentes", () => {
    const prevProvider = process.env.STORAGE_PROVIDER;
    const prevBlob = process.env.BLOB_READ_WRITE_TOKEN;
    const prevR2 = process.env.R2_BUCKET;

    process.env.STORAGE_PROVIDER = "vercel_blob";
    expect(detectStorageProvider()).toBe("vercel_blob");

    process.env.STORAGE_PROVIDER = "r2";
    expect(detectStorageProvider()).toBe("r2");

    delete process.env.STORAGE_PROVIDER;
    delete process.env.R2_BUCKET;
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    expect(detectStorageProvider()).toBe("vercel_blob");

    // Restaurar
    if (prevProvider !== undefined) process.env.STORAGE_PROVIDER = prevProvider;
    else delete process.env.STORAGE_PROVIDER;
    if (prevBlob !== undefined) process.env.BLOB_READ_WRITE_TOKEN = prevBlob;
    else delete process.env.BLOB_READ_WRITE_TOKEN;
    if (prevR2 !== undefined) process.env.R2_BUCKET = prevR2;
    else delete process.env.R2_BUCKET;
  });

  it("firma y verifica parámetros de subida para Vercel Blob", () => {
    const params = {
      key: "raw_mi/2026/12/11111111-1111-4111-8111-111111111111.webm",
      contentType: "audio/webm",
      contentLength: 12345,
      clientUuid: "11111111-1111-4111-8111-111111111111",
      expiresEpochSec: Math.floor(Date.now() / 1000) + 300,
    };
    const sig = signBlobUploadParams(params);
    expect(verifyBlobUploadSignature({ ...params, signature: sig })).toBe(true);
    expect(
      verifyBlobUploadSignature({ ...params, contentLength: 99999, signature: sig })
    ).toBe(false);
    expect(
      verifyBlobUploadSignature({
        ...params,
        expiresEpochSec: Math.floor(Date.now() / 1000) - 10,
        signature: sig,
      })
    ).toBe(false);
  });

  it("construye claves raw_mi/YYYY/MM/uuid.ext correctamente", () => {
    const key = buildRawKey(
      "22222222-2222-4222-8222-222222222222",
      "audio/wav",
      new Date("2026-12-04T00:00:00Z")
    );
    expect(key).toBe("raw_mi/2026/12/22222222-2222-4222-8222-222222222222.wav");
    expect(mimeToExtension("audio/webm;codecs=opus")).toBe("webm");
    expect(mimeToExtension("audio/wave")).toBe("wav");
  });

  it("valida dominios confiables de Vercel Blob y sanea nombres de archivo", () => {
    expect(
      isTrustedVercelBlobUrl("https://abc.public.blob.vercel-storage.com/raw_mi/a.webm")
    ).toBe(true);
    expect(
      isTrustedVercelBlobUrl("https://blob.vercel-storage.com/raw_mi/a.webm")
    ).toBe(true);
    expect(
      isTrustedVercelBlobUrl("http://abc.blob.vercel-storage.com/raw_mi/a.webm")
    ).toBe(false);
    expect(
      isTrustedVercelBlobUrl("https://blob.vercel-storage.com.evil.example/a.webm")
    ).toBe(false);
    expect(isTrustedVercelBlobUrl("https://attacker.example/steal")).toBe(false);

    expect(sanitizeFilenameSegment("../../etc/passwd", "libre")).toBe("etc_passwd");
    expect(sanitizeFilenameSegment("u01_001", "libre")).toBe("u01_001");
    expect(sanitizeFilenameSegment("///", "libre")).toBe("libre");
  });
});
