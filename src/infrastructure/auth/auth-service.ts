import { eq } from 'drizzle-orm';
import { createDb } from '../db/client';
import { authBackupCodes, type UserRow } from '../db/schema';
import { generateBackupCodes, hashBackupCode, consumeBackupCode } from './backup-codes';
import {
  createSessionToken,
  getSessionTtlSeconds,
  verifySessionToken,
  type SessionPayload,
} from './session';
import { checkLoginRateLimit, hashIpAddress, recordAuthAttempt } from './rate-limit';
import { verifyTotp } from './totp';
import {
  bumpSessionVersion,
  createOwnerUser,
  findFirstUser,
  findUserById,
  recordLastLogin,
} from './user-repository';

export class AuthConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthConfigurationError';
  }
}

export interface LoginInput {
  code?: string;
  backupCode?: string;
}

export interface LoginMeta {
  ipAddress: string;
  nowMs?: number;
}

export type LoginOutcome =
  | {
      ok: true;
      user: UserRow;
      token: string;
      expiresAt: string;
    }
  | {
      ok: false;
      reason: 'invalid_credentials';
    }
  | {
      ok: false;
      reason: 'rate_limited';
      retryAfterSeconds: number;
    };

export interface AuthenticatedSession {
  user: UserRow;
  payload: SessionPayload;
}

export type BackupCodeIssueOutcome =
  { ok: true; codes: string[]; generatedAt: string } | { ok: false; reason: 'already_issued' };

function requireSecret(value: string | undefined, name: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new AuthConfigurationError(`${name} is not configured`);
  }
  return trimmed;
}

async function getConfiguredOwnerEmail(env: Env): Promise<string> {
  return requireSecret(env.AUTH_USER_EMAIL, 'AUTH_USER_EMAIL').toLowerCase();
}

async function resolveOwner(env: Env, email: string): Promise<UserRow | undefined> {
  const db = createDb(env.DB);
  const existingOwner = await findFirstUser(db);
  if (!existingOwner) {
    return undefined;
  }

  if (existingOwner.email !== email) {
    throw new AuthConfigurationError(
      'AUTH_USER_EMAIL does not match the provisioned owner account',
    );
  }

  return existingOwner;
}

export async function login(env: Env, input: LoginInput, meta: LoginMeta): Promise<LoginOutcome> {
  const nowMs = meta.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const email = await getConfiguredOwnerEmail(env);
  const sessionKey = requireSecret(env.AUTH_SESSION_KEY, 'AUTH_SESSION_KEY');

  const db = createDb(env.DB);
  const ipHash = await hashIpAddress(env, meta.ipAddress);

  const rateLimit = await checkLoginRateLimit(db, ipHash, nowMs);
  if (!rateLimit.allowed) {
    return {
      ok: false,
      reason: 'rate_limited',
      retryAfterSeconds: rateLimit.retryAfterSeconds ?? 60,
    };
  }

  const owner = await resolveOwner(env, email);
  let user = owner;
  let authenticated = false;

  if (input.backupCode) {
    if (owner) {
      authenticated = await consumeBackupCode(db, owner.id, input.backupCode, nowIso);
    }
  } else if (input.code) {
    const totpSecret = requireSecret(env.AUTH_TOTP_SECRET, 'AUTH_TOTP_SECRET');
    authenticated = verifyTotp(totpSecret, input.code, nowMs);

    if (authenticated && !user) {
      user = await createOwnerUser(db, email, env.AUTH_USER_NAME, nowIso);
    }
  }

  if (!authenticated || !user) {
    await recordAuthAttempt(db, ipHash, false, nowMs);
    return { ok: false, reason: 'invalid_credentials' };
  }

  await recordAuthAttempt(db, ipHash, true, nowMs);
  await recordLastLogin(db, user.id, nowIso);

  const session = await createSessionToken({
    userId: user.id,
    sessionVersion: user.sessionVersion,
    key: sessionKey,
    ttlSeconds: getSessionTtlSeconds(env),
    nowMs,
  });

  return {
    ok: true,
    user,
    token: session.token,
    expiresAt: new Date(session.payload.exp * 1000).toISOString(),
  };
}

export async function authenticateSession(
  env: Env,
  token: string,
  nowMs = Date.now(),
): Promise<AuthenticatedSession | null> {
  const sessionKey = requireSecret(env.AUTH_SESSION_KEY, 'AUTH_SESSION_KEY');
  const payload = await verifySessionToken(token, sessionKey, nowMs);
  if (!payload) {
    return null;
  }

  const db = createDb(env.DB);
  const user = await findUserById(db, payload.sub);
  if (!user || user.sessionVersion !== payload.sv) {
    return null;
  }

  return { user, payload };
}

export async function revokeAllSessions(
  env: Env,
  userId: string,
  nowMs = Date.now(),
): Promise<number> {
  const db = createDb(env.DB);
  return bumpSessionVersion(db, userId, new Date(nowMs).toISOString());
}

export async function issueBackupCodes(
  env: Env,
  userId: string,
  nowMs = Date.now(),
): Promise<BackupCodeIssueOutcome> {
  const db = createDb(env.DB);
  const existing = await db
    .select({ id: authBackupCodes.id })
    .from(authBackupCodes)
    .where(eq(authBackupCodes.userId, userId))
    .limit(1);

  if (existing.length > 0) {
    return { ok: false, reason: 'already_issued' };
  }

  const codes = generateBackupCodes();
  const generatedAt = new Date(nowMs).toISOString();
  const hashes = await Promise.all(codes.map((code) => hashBackupCode(code)));

  const insertStatements = hashes.map((codeHash) =>
    db.insert(authBackupCodes).values({
      id: crypto.randomUUID(),
      userId,
      codeHash,
      createdAt: generatedAt,
      usedAt: null,
    }),
  );

  await db.batch(
    insertStatements as [(typeof insertStatements)[number], ...(typeof insertStatements)[number][]],
  );

  return { ok: true, codes, generatedAt };
}
