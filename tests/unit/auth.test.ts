import { describe, expect, it, beforeAll } from "vitest";
import {
  constantTimeEqual,
  createSessionToken,
  hashPassword,
  verifyPassword,
  verifySessionToken,
} from "@/lib/auth";

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://u:p@localhost:5432/db";
  process.env.R2_ACCOUNT_ID = "acc1234";
  process.env.R2_ACCESS_KEY_ID = "key1234";
  process.env.R2_SECRET_ACCESS_KEY = "secret12345678";
  process.env.R2_BUCKET = "bucket-test";
  process.env.R2_ENDPOINT = "https://acc1234.r2.cloudflarestorage.com";
  process.env.APP_ORIGIN = "https://example.vercel.app";
  process.env.SESSION_SECRET = "a".repeat(40);
  process.env.RATE_LIMIT_SALT = "b".repeat(40);
});

describe("auth", () => {
  it("hashea y verifica contraseñas correctamente", async () => {
    const hash = await hashPassword("ClaveSegura#2026");
    expect(await verifyPassword("ClaveSegura#2026", hash)).toBe(true);
    expect(await verifyPassword("Incorrecta", hash)).toBe(false);
  });

  it("firma y verifica el JWT de sesión", async () => {
    const token = await createSessionToken({
      adminId: "11111111-1111-4111-8111-111111111111",
      email: "admin@example.com",
    });
    const parsed = await verifySessionToken(token);
    expect(parsed).toEqual({
      adminId: "11111111-1111-4111-8111-111111111111",
      email: "admin@example.com",
    });
    expect(await verifySessionToken("token.invalido.jwt")).toBeNull();
  });

  it("compara cadenas en tiempo constante", () => {
    expect(constantTimeEqual("tkn_ABCDEF12", "tkn_ABCDEF12")).toBe(true);
    expect(constantTimeEqual("tkn_ABCDEF12", "tkn_ABCDEF13")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });
});
