import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
const parameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const keyLength = 64;
const unusedSalt = randomBytes(16);
const unusedKey = Buffer.alloc(keyLength);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, keyLength, parameters);
  return `scrypt-v1:${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password, passwordHash) {
  const [version, saltHex, keyHex] = passwordHash?.split(':') ?? [];
  const validHash = version === 'scrypt-v1' && /^[a-f0-9]{32}$/.test(saltHex) && /^[a-f0-9]{128}$/.test(keyHex);
  const salt = validHash ? Buffer.from(saltHex, 'hex') : unusedSalt;
  const expected = validHash ? Buffer.from(keyHex, 'hex') : unusedKey;
  const actual = await deriveKey(password, salt, keyLength, parameters);
  return timingSafeEqual(actual, expected) && validHash;
}
