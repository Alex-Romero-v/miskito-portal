import crypto from "node:crypto";
import { lt, sql } from "drizzle-orm";
import { getDb } from "./db";
import { rateLimits } from "./schema";
import { getAuthEnv } from "./env";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function hashRateLimitKey(raw: string, salt?: string): string {
  const secret = salt ?? getAuthEnv().RATE_LIMIT_SALT;
  return crypto.createHmac("sha256", secret).update(raw).digest("hex");
}

export function extractClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || "unknown";
}

export async function checkRateLimit(params: {
  scope: string;
  identifier: string;
  limit: number;
  windowMs: number;
}): Promise<RateLimitResult> {
  const db = getDb();
  const key = hashRateLimitKey(`${params.scope}:${params.identifier}`);
  const now = new Date();
  const windowStartCutoff = new Date(now.getTime() - params.windowMs);
  const expiryCutoff = new Date(
    now.getTime() - Math.max(params.windowMs, 10 * 60_000)
  );

  // Limpieza oportunista de ventanas expiradas (> 10 min)
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, expiryCutoff));

  // Operación atómica (evita condición de carrera TOCTOU bajo ráfagas concurrentes):
  // si la ventana expiró, reinicia count = 1 y window_start = now; si sigue vigente, incrementa.
  const rows = await db
    .insert(rateLimits)
    .values({ key, windowStart: now, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        windowStart: sql`CASE WHEN ${rateLimits.windowStart} <= ${windowStartCutoff} THEN ${now} ELSE ${rateLimits.windowStart} END`,
        count: sql`CASE WHEN ${rateLimits.windowStart} <= ${windowStartCutoff} THEN 1 ELSE ${rateLimits.count} + 1 END`,
      },
    })
    .returning({
      count: rateLimits.count,
      windowStart: rateLimits.windowStart,
    });

  const row = rows[0];
  const currentCount = Number(row?.count ?? 1);
  const rowWindowStart =
    row?.windowStart instanceof Date ? row.windowStart : now;
  const elapsed = Math.max(0, now.getTime() - rowWindowStart.getTime());
  const retryAfterSec = Math.max(
    1,
    Math.ceil((params.windowMs - elapsed) / 1000)
  );

  if (currentCount > params.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, params.limit - currentCount),
    retryAfterSec,
  };
}
