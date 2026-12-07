import { gcm } from '@noble/ciphers/aes.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { BackupError } from '../contracts/backup';
import type { RandomBytes } from '../security/types';

/**
 * Encrypted envelope (binary), all header bytes are authenticated as AES-GCM AAD:
 *   "FNYB" | envVersion(1) | kdfId(1: scrypt) | log2N(1) | r(1) | p(1) | salt(16) | nonce(12) | ciphertext || tag(16)
 */
const MAGIC = Uint8Array.from([0x46, 0x4e, 0x59, 0x42]);
const ENV_VERSION = 1;
const KDF_SCRYPT = 1;
const SALT_LEN = 16;
const NONCE_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = 4 + 1 + 1 + 1 + 1 + 1 + SALT_LEN + NONCE_LEN;

/** Written cost: N = 2^17 (OWASP-range for scrypt r=8,p=1; ~128 MiB). Files written with 2^15..2^17 stay readable. */
export const KDF_DEFAULT = { log2N: 17, r: 8, p: 1 } as const;
export const MIN_PASSPHRASE_LENGTH = 8;
/**
 * Bounds accepted when READING a file, checked BEFORE deriving anything, so a crafted header cannot force an
 * absurd (memory/CPU DoS) or weak derivation. 2^15 = files written by earlier builds.
 */
const LOG2N_MIN = 15;
const LOG2N_MAX = 17;

const DECRYPT_FAILED = 'Could not decrypt the backup. Check the passphrase, or the file may be damaged.';

export function isEncryptedEnvelope(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((b, i) => bytes[i] === b);
}

const normPass = (p: string) => p.normalize('NFKC');

async function deriveKey(passphrase: string, salt: Uint8Array, log2N: number, r: number, p: number): Promise<Uint8Array> {
  const N = 2 ** log2N;
  return scryptAsync(new TextEncoder().encode(normPass(passphrase)), salt, {
    N, r, p, dkLen: 32, maxmem: 128 * r * (N + p + 1) + 4096, asyncTick: 10,
  });
}

export async function encryptBytes(
  plain: Uint8Array, passphrase: string, randomBytes: RandomBytes, kdf: { log2N: number; r: number; p: number } = KDF_DEFAULT,
): Promise<Uint8Array> {
  if (typeof passphrase !== 'string' || [...passphrase].length < MIN_PASSPHRASE_LENGTH) {
    throw new BackupError('weak_passphrase', `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters`);
  }
  if (kdf.log2N < LOG2N_MIN) throw new BackupError('weak_passphrase', 'KDF cost too low');
  if (kdf.log2N > LOG2N_MAX) throw new Error('KDF cost above the readable maximum');
  const salt = randomBytes(SALT_LEN);
  const nonce = randomBytes(NONCE_LEN);
  if (salt.length !== SALT_LEN || nonce.length !== NONCE_LEN) throw new Error('Random source returned wrong length');
  const header = new Uint8Array(HEADER_LEN);
  header.set(MAGIC, 0);
  header.set([ENV_VERSION, KDF_SCRYPT, kdf.log2N, kdf.r, kdf.p], 4);
  header.set(salt, 9);
  header.set(nonce, 9 + SALT_LEN);
  const key = await deriveKey(passphrase, salt, kdf.log2N, kdf.r, kdf.p);
  try {
    const ct = gcm(key, nonce, header).encrypt(plain);
    const out = new Uint8Array(HEADER_LEN + ct.length);
    out.set(header, 0);
    out.set(ct, HEADER_LEN);
    return out;
  } finally {
    key.fill(0);
  }
}

/** Throws BackupError('decrypt_failed') with one generic message for wrong passphrase, tampering and truncation. */
export async function decryptBytes(envelope: Uint8Array, passphrase: string): Promise<Uint8Array> {
  if (envelope.length < HEADER_LEN + TAG_LEN) throw new BackupError('decrypt_failed', DECRYPT_FAILED);
  const [ver, kdfId, log2N, r, p] = envelope.subarray(4, 9);
  if (ver !== ENV_VERSION || kdfId !== KDF_SCRYPT || r !== 8 || p !== 1 || log2N < LOG2N_MIN || log2N > LOG2N_MAX) {
    throw new BackupError('decrypt_failed', DECRYPT_FAILED);
  }
  const header = envelope.slice(0, HEADER_LEN);
  const salt = header.subarray(9, 9 + SALT_LEN);
  const nonce = header.subarray(9 + SALT_LEN, HEADER_LEN);
  const key = await deriveKey(passphrase, salt, log2N, r, p);
  try {
    return gcm(key, nonce, header).decrypt(envelope.subarray(HEADER_LEN));
  } catch {
    throw new BackupError('decrypt_failed', DECRYPT_FAILED);
  } finally {
    key.fill(0);
  }
}
