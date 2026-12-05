import crypto from "node:crypto";
import { lt, eq, sql } from "drizzle-orm";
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
  const expiryCutoff = new Date(
    now.getTime() - Math.max(params.windowMs, 10 * 60_000)
  );

  // Limpieza oportunista de ventanas expiradas (> 10 min)
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, expiryCutoff));

  const existing = await db
    .select()
    .from(rateLimits)
    .where(eq(rateLimits.key, key))
    .limit(1);

  const row = existing[0];
  if (!row || now.getTime() - row.windowStart.getTime() >= params.windowMs) {
    await db
      .insert(rateLimits)
      .values({ key, windowStart: now, count: 1 })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: { windowStart: now, count: 1 },
      });
    return {
      allowed: true,
      remaining: Math.max(0, params.limit - 1),
      retryAfterSec: Math.ceil(params.windowMs / 1000),
    };
  }

  if (row.count >= params.limit) {
    const elapsed = now.getTime() - row.windowStart.getTime();
    const retryAfterSec = Math.max(
      1,
      Math.ceil((params.windowMs - elapsed) / 1000)
    );
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  await db
    .update(rateLimits)
    .set({ count: sql`${rateLimits.count} + 1` })
    .where(eq(rateLimits.key, key));

  return {
    allowed: true,
    remaining: Math.max(0, params.limit - (row.count + 1)),
    retryAfterSec: Math.ceil(
      (params.windowMs - (now.getTime() - row.windowStart.getTime())) / 1000
    ),
  };
}
