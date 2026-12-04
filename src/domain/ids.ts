const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TIME_LENGTH = 10;
const RANDOM_LENGTH = 16;

let lastTime = -1;
let lastRandom: number[] = [];

function encodeTime(timestamp: number): string {
  let time = BigInt(timestamp);
  let output = '';
  for (let index = 0; index < TIME_LENGTH; index += 1) {
    output = ENCODING[Number(time % 32n)]! + output;
    time /= 32n;
  }
  return output;
}

function randomDigits(): number[] {
  const bytes = crypto.getRandomValues(new Uint8Array(RANDOM_LENGTH));
  return Array.from(bytes, (byte) => byte % 32);
}

function incrementRandom(digits: number[]): number[] {
  const next = [...digits];
  for (let index = next.length - 1; index >= 0; index -= 1) {
    if (next[index]! < 31) {
      next[index] = next[index]! + 1;
      return next;
    }
    next[index] = 0;
  }
  return randomDigits();
}

/**
 * Monotonic ULID-style identifier: 10 base32 time characters followed by 16
 * base32 random characters. Monotonic within the same millisecond so ledger
 * ordering is deterministic without a database sequence.
 */
export function newId(): string {
  const now = Date.now();
  if (now > lastTime) {
    lastTime = now;
    lastRandom = randomDigits();
  } else {
    lastRandom = incrementRandom(lastRandom);
  }

  return encodeTime(lastTime) + lastRandom.map((digit) => ENCODING[digit]!).join('');
}
