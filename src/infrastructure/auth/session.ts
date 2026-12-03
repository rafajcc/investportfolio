import { z } from 'zod';
import { base64UrlDecode, base64UrlEncode, hmacSha256, importHmacKey } from './crypto';

export const SESSION_COOKIE_NAME = '__Host-pcc_session';
export const DEFAULT_SESSION_TTL_SECONDS = 2_592_000;
const MIN_SESSION_TTL_SECONDS = 3_600;
const MAX_SESSION_TTL_SECONDS = 7_776_000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const sessionPayloadSchema = z.object({
  sub: z.string().min(1),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
  sv: z.number().int().positive(),
});

export interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
  sv: number;
}

export interface CreateSessionOptions {
  userId: string;
  sessionVersion: number;
  key: string;
  ttlSeconds: number;
  nowMs?: number;
}

export interface CreatedSession {
  token: string;
  payload: SessionPayload;
}

export function getSessionTtlSeconds(env: Pick<Env, 'AUTH_SESSION_TTL_SECONDS'>): number {
  const raw = env.AUTH_SESSION_TTL_SECONDS?.trim();
  if (!raw) {
    return DEFAULT_SESSION_TTL_SECONDS;
  }

  const parsed = Number(raw);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_SESSION_TTL_SECONDS ||
    parsed > MAX_SESSION_TTL_SECONDS
  ) {
    return DEFAULT_SESSION_TTL_SECONDS;
  }
  return parsed;
}

export async function createSessionToken({
  userId,
  sessionVersion,
  key,
  ttlSeconds,
  nowMs = Date.now(),
}: CreateSessionOptions): Promise<CreatedSession> {
  const issuedAt = Math.floor(nowMs / 1000);
  const payload: SessionPayload = {
    sub: userId,
    iat: issuedAt,
    exp: issuedAt + ttlSeconds,
    sv: sessionVersion,
  };

  const encodedPayload = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const signedValue = `v1.${encodedPayload}`;
  const signature = await hmacSha256(key, signedValue);

  return {
    token: `${signedValue}.${base64UrlEncode(signature)}`,
    payload,
  };
}

export async function verifySessionToken(
  token: string,
  key: string,
  nowMs = Date.now(),
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [version, encodedPayload, encodedSignature] = parts;
  if (version !== 'v1' || !encodedPayload || !encodedSignature) {
    return null;
  }

  const signature = base64UrlDecode(encodedSignature);
  if (!signature) {
    return null;
  }

  const hmacKey = await importHmacKey(key);
  const validSignature = await crypto.subtle.verify(
    'HMAC',
    hmacKey,
    signature,
    textEncoder.encode(`v1.${encodedPayload}`),
  );
  if (!validSignature) {
    return null;
  }

  const payloadBytes = base64UrlDecode(encodedPayload);
  if (!payloadBytes) {
    return null;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(textDecoder.decode(payloadBytes));
  } catch {
    return null;
  }

  const parsedPayload = sessionPayloadSchema.safeParse(parsedJson);
  if (!parsedPayload.success) {
    return null;
  }

  const payload = parsedPayload.data;
  if (payload.exp <= payload.iat) {
    return null;
  }

  if (payload.exp <= Math.floor(nowMs / 1000)) {
    return null;
  }

  return payload;
}
