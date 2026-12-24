import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { loadPrivateKey, exportRawPublicKey, signPassToken, verifyPassToken, PassClaims } from './passToken.js';

const claims: PassClaims = { v: 2, e: 'evt_1', b: 'BK-1', r: 'reg_1', iat: 1700000000 };

test('round-trips with a base64url seed', () => {
  const pem = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const fromPem = loadPrivateKey(pem);
  const seed = (fromPem.export({ format: 'der', type: 'pkcs8' }) as Buffer).subarray(-32).toString('base64url');
  const fromSeed = loadPrivateKey(seed);
  assert.equal(exportRawPublicKey(fromPem), exportRawPublicKey(fromSeed));
  const token = signPassToken(claims, fromSeed);
  assert.deepEqual(verifyPassToken(token, fromPem), claims);
});

test('rejects tampered claims and foreign keys', () => {
  const key = loadPrivateKey(generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString());
  const other = loadPrivateKey(generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString());
  const token = signPassToken(claims, key);
  const [p, , s] = token.split('.');
  const forged = `${p}.${Buffer.from(JSON.stringify({ ...claims, r: 'reg_2' })).toString('base64url')}.${s}`;
  assert.equal(verifyPassToken(forged, key), null);
  assert.equal(verifyPassToken(token, other), null);
});
