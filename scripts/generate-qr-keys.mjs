#!/usr/bin/env node
// Generates the Ed25519 key pair for signed QR passes.
//   private seed → Cloud Functions secret QR_SIGNING_PRIVATE_KEY (never commit it)
//   public key   → VITE_QR_PUBLIC_KEY in the web app's .env (safe to ship)
import { generateKeyPairSync } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32).toString('base64url');
const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');

console.log('QR_SIGNING_PRIVATE_KEY (secret, for: firebase functions:secrets:set QR_SIGNING_PRIVATE_KEY)');
console.log(seed);
console.log('');
console.log('VITE_QR_PUBLIC_KEY (add to .env / hosting build env)');
console.log(pub);
