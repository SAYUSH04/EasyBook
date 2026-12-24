import QRCode from 'qrcode';

export interface ParsedQRPayload {
  isValid: boolean;
  /** SIGNED_QR: verified server-signed pass. MANUAL_ID: a typed booking/registration id lookup. */
  method?: 'SIGNED_QR' | 'MANUAL_ID';
  eventId?: string;
  bookingId?: string;
  registrationId?: string;
  issuedAt?: number;
  rawPayload: string;
  error?: string;
}

/**
 * Signed pass format (minted only by the issuePassToken Cloud Function):
 *   EB2.<base64url(JSON claims)>.<base64url(Ed25519 signature over "EB2.<claims>")>
 * Claims: { v: 2, e: eventId, b: bookingId, r: registrationId, iat }
 *
 * The private key lives only in the Cloud Function's secret. This file holds
 * only the public key, so the browser can check a pass but never create one.
 */
const TOKEN_PREFIX = 'EB2';
const PUBLIC_KEY_B64URL: string = (import.meta.env?.VITE_QR_PUBLIC_KEY as string | undefined) || '';

export function isSignedPassToken(payload: string | undefined | null): boolean {
  return !!payload && payload.trim().startsWith(`${TOKEN_PREFIX}.`);
}

function b64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cachedKey: Promise<CryptoKey> | null = null;
function getVerifyKey(): Promise<CryptoKey> {
  if (!cachedKey) {
    cachedKey = crypto.subtle.importKey('raw', b64UrlToBytes(PUBLIC_KEY_B64URL), { name: 'Ed25519' }, false, [
      'verify',
    ]);
    cachedKey.catch(() => {
      cachedKey = null;
    });
  }
  return cachedKey;
}

/**
 * Verifies a scanned QR payload and extracts its identifiers.
 * A pass is valid only if its Ed25519 signature checks out against the
 * configured public key. Plain BK-/REG- ids are accepted as a manual lookup.
 */
export async function parseQRPayload(payload: string): Promise<ParsedQRPayload> {
  if (!payload || typeof payload !== 'string') {
    return { isValid: false, rawPayload: payload || '', error: 'Empty or invalid QR code format' };
  }
  const raw = payload.trim();

  if (raw.startsWith('BK-') || raw.startsWith('REG-') || raw.startsWith('reg_')) {
    return { isValid: true, method: 'MANUAL_ID', bookingId: raw, registrationId: raw, rawPayload: raw };
  }

  if (raw.startsWith('EASYBOOK:v1:')) {
    return {
      isValid: false,
      rawPayload: raw,
      error: 'Outdated unsigned pass. Ask the attendee to reopen their pass to get a secure one.',
    };
  }

  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) {
    return { isValid: false, rawPayload: raw, error: 'Unrecognized EasyBook QR format' };
  }

  if (!PUBLIC_KEY_B64URL) {
    return {
      isValid: false,
      rawPayload: raw,
      error: 'Pass verification is not configured on this scanner (VITE_QR_PUBLIC_KEY is missing).',
    };
  }

  let verified = false;
  try {
    verified = await crypto.subtle.verify(
      { name: 'Ed25519' },
      await getVerifyKey(),
      b64UrlToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
  } catch (e) {
    console.error('QR signature verification error:', e);
    return { isValid: false, rawPayload: raw, error: 'Could not verify the pass signature on this device.' };
  }

  if (!verified) {
    return { isValid: false, rawPayload: raw, error: 'Security signature mismatch — forged or tampered QR code' };
  }

  try {
    const claims = JSON.parse(new TextDecoder().decode(b64UrlToBytes(parts[1])));
    if (claims?.v !== 2 || typeof claims.e !== 'string' || typeof claims.b !== 'string' || typeof claims.r !== 'string') {
      throw new Error('bad claims');
    }
    return {
      isValid: true,
      method: 'SIGNED_QR',
      eventId: claims.e,
      bookingId: claims.b,
      registrationId: claims.r,
      issuedAt: claims.iat,
      rawPayload: raw,
    };
  } catch {
    return { isValid: false, rawPayload: raw, error: 'Malformed pass contents' };
  }
}

/**
 * Generates a data URL for a QR code image
 */
export async function generateQRDataUrl(data: string): Promise<string> {
  try {
    return await QRCode.toDataURL(data, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 280,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });
  } catch (err) {
    console.error('QR code generation failed:', err);
    return '';
  }
}
