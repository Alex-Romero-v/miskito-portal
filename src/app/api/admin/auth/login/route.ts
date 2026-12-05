import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { admins, auditLog } from "@/lib/schema";
import {
  buildSessionCookie,
  createSessionToken,
  decryptTotpSecret,
  verifyPassword,
  verifyTotpCode,
} from "@/lib/auth";
import { getHealthStatus } from "@/lib/env";
import { checkRateLimit, extractClientIp } from "@/lib/rateLimit";
import { loginSchema } from "@/lib/validate";

// Hash dummy válido de bcrypt para igualar tiempos cuando el correo no existe
const DUMMY_HASH =
  "$2a$12$C6UzMDM.H6dfI/f/IKcEeO7eM2E9v5K0K9v2h5u3n5e9v5K0K9v2h";

export async function POST(req: NextRequest) {
  const health = getHealthStatus();
  if (!health.db_configured || !health.auth_configured) {
    return NextResponse.json(
      {
        error: "server_not_configured",
        db_configured: health.db_configured,
        auth_configured: health.auth_configured,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_credentials" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const emailNormalized = parsed.data.email.toLowerCase();
  const ip = extractClientIp(req.headers);

  try {
    const rl = await checkRateLimit({
      scope: "admin_login",
      identifier: `${emailNormalized}:${ip}`,
      limit: 5,
      windowMs: 15 * 60_000,
    });

    if (!rl.allowed) {
      return NextResponse.json(
        { error: "rate_limited" },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(rl.retryAfterSec),
          },
        }
      );
    }

    const db = getDb();
    const rows = await db
      .select()
      .from(admins)
      .where(eq(admins.email, emailNormalized))
      .limit(1);

    const admin = rows[0];
    const hashToCheck = admin ? admin.passwordHash : DUMMY_HASH;
    const passwordOk = await verifyPassword(parsed.data.password, hashToCheck);

    if (!admin || !passwordOk) {
      return NextResponse.json(
        { error: "invalid_credentials" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (admin.totpSecretEnc) {
      if (!parsed.data.totp) {
        return NextResponse.json(
          { error: "totp_required" },
          { status: 401, headers: { "Cache-Control": "no-store" } }
        );
      }
      const secret = decryptTotpSecret(admin.totpSecretEnc);
      if (!verifyTotpCode(secret, parsed.data.totp)) {
        return NextResponse.json(
          { error: "invalid_credentials" },
          { status: 401, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const token = await createSessionToken({
      adminId: admin.id,
      email: admin.email,
    });

    await db.insert(auditLog).values({
      adminId: admin.id,
      action: "login",
      detail: { totp: Boolean(admin.totpSecretEnc) },
    });

    const res = NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
    res.cookies.set(buildSessionCookie(token));
    return res;
  } catch (err) {
    console.error("Error en /api/admin/auth/login:", err);
    return NextResponse.json(
      { error: "db_error" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
