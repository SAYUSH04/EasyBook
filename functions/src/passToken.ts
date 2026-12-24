import { createPrivateKey, createPublicKey, sign, verify, KeyObject } from 'node:crypto';

/**
 * EasyBook signed pass token (v2).
 *
 * Format: EB2.<base64url(JSON claims)>.<base64url(Ed25519 signature)>
 * The signature covers the ASCII bytes of "EB2.<claims segment>".
 *
 * Only the Cloud Function holds the Ed25519 private key, so only the server
 * can mint a pass. Scanners verify with the public key, which is safe to ship
 * in the frontend bundle and lets verification work offline.
 */
export const TOKEN_PREFIX = 'EB2';

export interface PassClaims {
  v: 2;
  /** eventId */
  e: string;
  /** bookingId */
  b: string;
  /** registrationId */
  r: string;
  /** issued at, unix seconds */
  iat: number;
}

const toB64Url = (buf: Buffer) => buf.toString('base64url');

/**
 * Loads the private key from the secret value. Accepts a PKCS#8 PEM, or the
 * raw 32-byte Ed25519 seed encoded as base64url (what scripts/generate-qr-keys.mjs prints).
 */
export function loadPrivateKey(secret: string): KeyObject {
  const trimmed = secret.trim();
  if (trimmed.startsWith('-----BEGIN')) {
    return createPrivateKey(trimmed);
  }
  const seed = Buffer.from(trimmed, 'base64url');
  if (seed.length !== 32) {
    throw new Error('QR signing key must be a PKCS#8 PEM or a 32-byte base64url Ed25519 seed');
  }
  // PKCS#8 DER prefix for an Ed25519 private key, followed by the 32-byte seed.
  const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
  return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}

/** Raw 32-byte public key, base64url: the value for VITE_QR_PUBLIC_KEY. */
export function exportRawPublicKey(privateKey: KeyObject): string {
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  return toB64Url(spki.subarray(spki.length - 32));
}

export function signPassToken(claims: PassClaims, privateKey: KeyObject): string {
  const body = `${TOKEN_PREFIX}.${toB64Url(Buffer.from(JSON.stringify(claims), 'utf8'))}`;
  const signature = sign(null, Buffer.from(body, 'ascii'), privateKey);
  return `${body}.${toB64Url(signature)}`;
}

/** Server-side verification, mirrors the browser verifier in src/utils/qr.ts. */
export function verifyPassToken(token: string, privateKey: KeyObject): PassClaims | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;
  const ok = verify(
    null,
    Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii'),
    createPublicKey(privateKey),
    Buffer.from(parts[2], 'base64url')
  );
  if (!ok) return null;
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as PassClaims;
}
