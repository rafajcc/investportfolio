import { and, desc, eq, gte, lt } from 'drizzle-orm';
import type { Database } from '../db/client';
import { authAttempts } from '../db/schema';
import { hmacSha256Hex } from './crypto';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * ONE_DAY_MS;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

const IP_FAILURE_LIMIT = 5;
const IP_HARD_FAILURE_LIMIT = 10;
const GLOBAL_FAILURE_LIMIT = 30;

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds?: number;
}

export async function hashIpAddress(env: Env, ipAddress: string): Promise<string> {
  const key = env.AUTH_IP_HASH_KEY?.trim() || env.AUTH_SESSION_KEY;
  return hmacSha256Hex(key, ipAddress.trim() || 'unknown');
}

function retryAfterSeconds(untilMs: number, nowMs: number): number {
  return Math.max(1, Math.ceil((untilMs - nowMs) / 1000));
}

export async function checkLoginRateLimit(
  db: Database,
  ipHash: string,
  nowMs: number,
): Promise<RateLimitDecision> {
  const sinceIso = new Date(nowMs - ONE_DAY_MS).toISOString();

  const ipFailures = await db
    .select({ attemptedAt: authAttempts.attemptedAt })
    .from(authAttempts)
    .where(
      and(
        eq(authAttempts.ipHash, ipHash),
        eq(authAttempts.success, false),
        gte(authAttempts.attemptedAt, sinceIso),
      ),
    )
    .orderBy(desc(authAttempts.attemptedAt))
    .limit(IP_HARD_FAILURE_LIMIT + 1);

  const globalFailures = await db
    .select({ attemptedAt: authAttempts.attemptedAt })
    .from(authAttempts)
    .where(and(eq(authAttempts.success, false), gte(authAttempts.attemptedAt, sinceIso)))
    .orderBy(desc(authAttempts.attemptedAt))
    .limit(GLOBAL_FAILURE_LIMIT + 1);

  const ipLockMs =
    ipFailures.length >= IP_HARD_FAILURE_LIMIT
      ? ONE_HOUR_MS
      : ipFailures.length >= IP_FAILURE_LIMIT
        ? FIFTEEN_MINUTES_MS
        : 0;

  const latestIpFailure = ipFailures[0]?.attemptedAt;
  if (ipLockMs > 0 && latestIpFailure) {
    const latestIpFailureMs = Date.parse(latestIpFailure);
    if (Number.isFinite(latestIpFailureMs)) {
      const untilMs = latestIpFailureMs + ipLockMs;
      if (nowMs < untilMs) {
        return { allowed: false, retryAfterSeconds: retryAfterSeconds(untilMs, nowMs) };
      }
    }
  }

  if (globalFailures.length >= GLOBAL_FAILURE_LIMIT) {
    const latestGlobalFailure = globalFailures[0]?.attemptedAt;
    if (latestGlobalFailure) {
      const latestGlobalFailureMs = Date.parse(latestGlobalFailure);
      if (Number.isFinite(latestGlobalFailureMs)) {
        const untilMs = latestGlobalFailureMs + ONE_HOUR_MS;
        if (nowMs < untilMs) {
          return { allowed: false, retryAfterSeconds: retryAfterSeconds(untilMs, nowMs) };
        }
      }
    }
  }

  return { allowed: true };
}

/**
 * Records an attempt and prunes history older than 30 days in the same D1 batch.
 */
export async function recordAuthAttempt(
  db: Database,
  ipHash: string,
  success: boolean,
  nowMs: number,
): Promise<void> {
  await db.batch([
    db.insert(authAttempts).values({
      id: crypto.randomUUID(),
      ipHash,
      attemptedAt: new Date(nowMs).toISOString(),
      success,
    }),
    db
      .delete(authAttempts)
      .where(lt(authAttempts.attemptedAt, new Date(nowMs - THIRTY_DAYS_MS).toISOString())),
  ]);
}
