const encoder = new TextEncoder();

export const SESSION_COOKIE = 'plyforge_session';
const PBKDF2_ITERATIONS = 100000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(input)));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password, saltB64 = null) {
  if (typeof password !== 'string' || password.length < 8 || !password.trim()) {
    throw new Error('Password must be at least 8 characters long.');
  }
  if (password.length > 128) {
    throw new Error('Password must be at most 128 characters long.');
  }
  const saltBytes = saltB64 ? fromBase64Url(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return {
    salt: toBase64Url(saltBytes),
    hash: toBase64Url(new Uint8Array(derived)),
  };
}

const DUMMY_SALT_B64 = 'AAAAAAAAAAAAAAAAAAAAAA';
const DUMMY_HASH_B64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export async function verifyPassword(password, expectedHash, salt) {
  const validInput = typeof password === 'string' && password.length >= 8 && password.length <= 128 && Boolean(password.trim());
  if (!validInput || !expectedHash || !salt) {
    // Run equal-cost dummy PBKDF2 work to reduce account-existence timing leaks.
    await hashPassword('dummy-timing-check-pw', DUMMY_SALT_B64).catch(() => {});
    return false;
  }
  const { hash } = await hashPassword(password, salt).catch(() => ({ hash: '' }));
  if (!hash) {
    return timingSafeEqualBytes(encoder.encode(DUMMY_HASH_B64), encoder.encode(expectedHash)) && false;
  }
  return timingSafeEqualBytes(encoder.encode(hash), encoder.encode(expectedHash));
}

export async function signValue(value, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return `${value}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySignedValue(signed, secret) {
  if (typeof signed !== 'string' || typeof secret !== 'string' || !signed || !secret) return null;
  const dot = signed.lastIndexOf('.');
  if (dot <= 0) return null;
  const value = signed.slice(0, dot);
  const expected = await signValue(value, secret);
  if (!timingSafeEqualBytes(encoder.encode(signed), encoder.encode(expected))) return null;
  return value;
}

export function parseCookies(cookieHeader = '') {
  const out = Object.create(null);
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key || key in out) continue;
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      // Ignore malformed percent-encoding instead of throwing 500.
    }
  }
  return out;
}

export function buildSessionCookie(signedToken, isHttps = true, maxAgeSec = Math.floor(SESSION_TTL_MS / 1000)) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(signedToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(isHttps = true) {
  return buildSessionCookie('', isHttps, 0);
}

export function sessionExpiresAt() {
  return Date.now() + SESSION_TTL_MS;
}

export function resetExpiresAt() {
  return Date.now() + RESET_TTL_MS;
}
