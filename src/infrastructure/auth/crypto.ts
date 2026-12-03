const textEncoder = new TextEncoder();

/**
 * Decodes base64url or standard base64 key material. The result must be exactly
 * 32 bytes, which is the only supported session/IP-hash key size.
 */
export function decodeKeyMaterial(value: string): Uint8Array {
  const compact = value.trim();
  if (!compact) {
    throw new Error('Key material is empty');
  }

  const decoded = base64UrlDecode(compact);
  if (!decoded || decoded.byteLength !== 32) {
    throw new Error('Key material must be base64/base64url encoding of exactly 32 bytes');
  }
  return decoded;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

export function base64UrlDecode(value: string): Uint8Array | null {
  const compact = value.trim();
  if (!compact || !/^[A-Za-z0-9+/_-]+={0,2}$/u.test(compact)) {
    return null;
  }

  const normalized = compact.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

const hmacKeyCache = new Map<string, Promise<CryptoKey>>();

export function importHmacKey(rawKey: string): Promise<CryptoKey> {
  const cached = hmacKeyCache.get(rawKey);
  if (cached) {
    return cached;
  }

  const key = crypto.subtle.importKey(
    'raw',
    decodeKeyMaterial(rawKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  hmacKeyCache.set(rawKey, key);
  return key;
}

export async function hmacSha256(rawKey: string, data: string): Promise<Uint8Array> {
  const key = await importHmacKey(rawKey);
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(data));
  return new Uint8Array(signature);
}

export async function hmacSha256Hex(rawKey: string, data: string): Promise<string> {
  return bytesToHex(await hmacSha256(rawKey, data));
}

export async function sha256Hex(data: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(data));
  return bytesToHex(new Uint8Array(digest));
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}
