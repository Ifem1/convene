/**
 * Local-only encrypted byte export. Callers must protect plaintext before and
 * after this function and choose a high-entropy, separately stored passphrase.
 * This module does not create notes, perform proofs, or contact a server.
 *
 * Version 1: PBKDF2-HMAC-SHA-256, 600,000 iterations, random 128-bit salt;
 * AES-256-GCM with random 96-bit IV, 128-bit authentication tag.
 * The exact serialized header is authenticated as additional data.
 */
const VERSION = 1;
const ITERATIONS = 600_000;
const MAX_PLAINTEXT = 64 * 1024;
const FIELDS = ['cipher', 'ciphertext', 'iterations', 'iv', 'kdf', 'salt', 'version'];
const encoder = new TextEncoder();

function cryptoApi() {
  if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) throw new Error('Web Crypto is unavailable');
  return globalThis.crypto;
}
function passwordBytes(password) {
  if (typeof password !== 'string' || [...password].length < 12 || encoder.encode(password).length > 1024) {
    throw new TypeError('Passphrase must contain at least 12 characters and at most 1024 UTF-8 bytes');
  }
  return encoder.encode(password);
}
function hex(bytes) { return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''); }
function unhex(value, minBytes, maxBytes) {
  if (typeof value !== 'string' || value.length % 2 || !/^[0-9a-f]+$/.test(value) || value.length < minBytes * 2 || value.length > maxBytes * 2) throw new TypeError('Invalid backup encoding');
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(value.slice(2 * i, 2 * i + 2), 16);
  return bytes;
}
function header(salt, iv) {
  return { version: VERSION, kdf: 'PBKDF2-SHA-256', iterations: ITERATIONS, cipher: 'AES-256-GCM', salt, iv };
}
async function deriveKey(password, salt, usage) {
  const subtle = cryptoApi().subtle;
  const pass = passwordBytes(password);
  try {
    const material = await subtle.importKey('raw', pass, 'PBKDF2', false, ['deriveKey']);
    return await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, material, { name: 'AES-GCM', length: 256 }, false, [usage]);
  } finally { pass.fill(0); }
}

/** Encrypt opaque bytes locally. Returns a serializable authenticated envelope. */
export async function encryptBackup(plaintext, password) {
  if (!(plaintext instanceof Uint8Array) || plaintext.length < 1 || plaintext.length > MAX_PLAINTEXT) throw new TypeError('Backup must contain 1 to 65536 bytes');
  const crypto = cryptoApi();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const metadata = header(hex(salt), hex(iv));
  const key = await deriveKey(password, salt, 'encrypt');
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify(metadata)), tagLength: 128 }, key, plaintext);
  return { ...metadata, ciphertext: hex(new Uint8Array(ciphertext)) };
}

/** Authenticate and decrypt a supported envelope; rejects modifications. */
export async function decryptBackup(envelope, password) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || Object.keys(envelope).sort().join(',') !== FIELDS.join(',')) throw new TypeError('Invalid backup envelope');
  if (envelope.version !== VERSION || envelope.kdf !== 'PBKDF2-SHA-256' || envelope.iterations !== ITERATIONS || envelope.cipher !== 'AES-256-GCM') throw new TypeError('Unsupported backup parameters');
  const salt = unhex(envelope.salt, 16, 16);
  const iv = unhex(envelope.iv, 12, 12);
  const ciphertext = unhex(envelope.ciphertext, 17, MAX_PLAINTEXT + 16);
  const key = await deriveKey(password, salt, 'decrypt');
  try {
    const plaintext = await cryptoApi().subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify(header(envelope.salt, envelope.iv))), tagLength: 128 }, key, ciphertext);
    return new Uint8Array(plaintext);
  } catch {
    throw new Error('Backup could not be authenticated');
  }
}
