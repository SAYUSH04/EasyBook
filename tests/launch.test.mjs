// Tests scripts/launch.mjs in a throwaway folder with stand-ins for the
// Firebase CLI, npm, Bun and the sign-in check. Run with: npm run test:launch
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PROJECT = 'demo-easybook';

// Keeps the "Firebase project" in state.json and logs each command it was given.
const FAKE_CLI = `
const fs = require('fs');
const file = require('path').resolve(__dirname, '../../../../state.json');
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const cmd = args.slice(0, args.findIndex((a) => a.startsWith('--')) >>> 0).join(' ') + (args.includes('--only') ? ' ' + args[args.indexOf('--only') + 1] : '');
state.log.push(cmd);
const done = (code, out = '') => { fs.writeFileSync(file, JSON.stringify(state)); process.stdout.write(out); process.exit(code); };
const reply = (r) => done(r.error ? 1 : 0, JSON.stringify(r.error ? { status: 'error', error: r.error } : { status: 'success', result: r.result }));
if (state.fail[cmd]) { const e = state.fail[cmd]; if (state.failOnce) delete state.fail[cmd]; args.includes('--json') ? reply({ error: e }) : done(1, e); }
if (cmd === 'login:list') reply({ result: state.signedIn ? [{ user: { email: 'a@b.c' } }] : undefined });
if (cmd === 'login') { state.signedIn = true; done(0); }
if (cmd === 'projects:list') reply({ result: state.projects.map((projectId) => ({ projectId })) });
if (cmd.startsWith('functions:secrets:get')) reply(state.secrets === null
  ? { error: 'Request to https://x/secrets/QR_SIGNING_PRIVATE_KEY/versions had HTTP Error: 404, Secret [projects/1/secrets/QR_SIGNING_PRIVATE_KEY] not found.' }
  : { result: { secrets: state.secrets.map((_, i) => ({ versionId: String(i + 1), state: 'ENABLED' })) } });
if (cmd.startsWith('functions:secrets:access')) done(0, state.secrets.at(-1) + '\\n');
if (cmd.startsWith('functions:secrets:set')) { state.secrets = [...(state.secrets ?? []), fs.readFileSync(0, 'utf8')]; done(0); }
done(0);
`;

const SIGN_IN_REPLY = `globalThis.fetch = async () => ({ json: async () => ({ error: { message: process.env.FAKE_SIGN_IN } }) });`;

function project(t, state = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'easybook launch '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name, text) => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  };
  put('scripts/launch.mjs', '');
  copyFileSync(new URL('../scripts/launch.mjs', import.meta.url), path.join(dir, 'scripts/launch.mjs'));
  put('firebase-applet-config.json', JSON.stringify({ apiKey: 'k', projectId: PROJECT, firestoreDatabaseId: 'db-1' }));
  put('node_modules/firebase-tools/lib/bin/firebase.js', FAKE_CLI);
  put('functions/package.json', '{}');
  put('fetch.mjs', SIGN_IN_REPLY);
  put('state.json', JSON.stringify({ signedIn: true, projects: [PROJECT], secrets: null, fail: {}, log: [], ...state }));
  put('bin/bun', '#!/bin/sh\nexit 0\n');
  put('bin/npm', '#!/bin/sh\ncase "$*" in "run build") mkdir -p dist/assets; echo "k=$VITE_QR_PUBLIC_KEY" > dist/assets/app.js;; esac\n');
  for (const f of ['bun', 'npm']) chmodSync(path.join(dir, 'bin', f), 0o755);

  return {
    put,
    read: (name) => (existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : null),
    state: () => JSON.parse(readFileSync(path.join(dir, 'state.json'), 'utf8')),
    launch(signIn = 'INVALID_LOGIN_CREDENTIALS') {
      const r = spawnSync(process.execPath, ['--import', `file://${encodeURI(dir)}/fetch.mjs`, 'scripts/launch.mjs'], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, FAKE_SIGN_IN: signIn },
      });
      return { code: r.status, out: r.stdout + r.stderr };
    },
  };
}

const ENV = '.env.production.local';

test('first launch creates keys, hides the private one, and deploys functions before rules', (t) => {
  const p = project(t);
  p.put(ENV, 'OTHER=1\n');
  const { code, out } = p.launch();
  assert.equal(code, 0, out);
  const { secrets, log } = p.state();
  assert.equal(secrets.length, 1);
  assert.ok(!out.includes(secrets[0]));
  assert.match(p.read(ENV), /^OTHER=1\nVITE_QR_PUBLIC_KEY=[\w-]{43}\n$/);
  assert.ok(!p.read(ENV).includes(secrets[0]));
  assert.equal(p.read(`functions/.env.${PROJECT}`), 'FIRESTORE_DATABASE_ID=db-1\n');
  assert.deepEqual(log.slice(-2), ['deploy functions', 'deploy firestore:rules,hosting']);
});

test('running again, or from a fresh copy of the folder, keeps the same keys', (t) => {
  const p = project(t);
  p.launch();
  const [env, { secrets }] = [p.read(ENV), p.state()];
  assert.equal(p.launch().code, 0);
  p.put(ENV, '');
  assert.equal(p.launch().code, 0);
  assert.equal(p.read(ENV), env);
  assert.deepEqual(p.state().secrets, secrets);
});

test('never creates or replaces keys when it is unsure', (t) => {
  const get = 'functions:secrets:get QR_SIGNING_PRIVATE_KEY';
  const cases = [
    { fail: { [get]: 'HTTP Error: 500, Internal error' } },
    { fail: { [get]: 'HTTP Error: 404, Not Found' } },
    { secrets: ['x'.repeat(43)], fail: { 'functions:secrets:access QR_SIGNING_PRIVATE_KEY': 'HTTP Error: 400, version is DISABLED' } },
    { secrets: ['not a key'] },
  ];
  for (const state of cases) {
    const p = project(t, state);
    const { code, out } = p.launch();
    assert.equal(code, 1);
    assert.match(out, /Nothing was changed/);
    assert.ok(!p.state().log.some((c) => /secrets:set|deploy/.test(c)));
    assert.equal(p.read(ENV), null);
  }
});

test('stops when the local and stored keys do not belong together', (t) => {
  const other = `VITE_QR_PUBLIC_KEY=${'A'.repeat(43)}\n`;
  for (const secrets of [null, [Buffer.alloc(32, 7).toString('base64url')]]) {
    const p = project(t, { secrets });
    p.put(ENV, other);
    const { code, out } = p.launch();
    assert.equal(code, 1);
    assert.match(out, /Nothing was changed/);
    assert.equal(p.read(ENV), other);
    assert.deepEqual(p.state().secrets, secrets);
  }
});

test('says what to fix', (t) => {
  const blaze = 'Your project must be on the Blaze (pay-as-you-go) plan to complete this command.';
  const cases = [
    [{ fail: { 'functions:secrets:get QR_SIGNING_PRIVATE_KEY': blaze } }, undefined, /not on the Blaze plan[\s\S]*usage\/details/],
    [{ fail: { 'deploy functions': blaze } }, undefined, /not on the Blaze plan/],
    [{ projects: ['someone-else'] }, undefined, /cannot see the Firebase project/],
    [{ fail: { 'projects:list': 'Your credentials are no longer valid. Please run firebase login --reauth' } }, undefined, /sign-in has expired/],
    [{}, 'PASSWORD_LOGIN_DISABLED', /Email sign-in is off[\s\S]*authentication\/providers/],
    [{ fail: { 'deploy functions': 'Something odd' } }, undefined, /Something odd/],
  ];
  for (const [state, signIn, expected] of cases) {
    const p = project(t, state);
    const { code, out } = p.launch(signIn);
    assert.equal(code, 1);
    assert.match(out, expected);
    assert.ok(!p.state().log.includes('deploy firestore:rules,hosting'));
  }
});

test('signs in when needed and gets past first-launch hiccups', (t) => {
  const p = project(t, {
    signedIn: false,
    failOnce: true,
    fail: {
      'deploy functions': 'Functions successfully deployed but could not set up cleanup policy in location us-central1.',
      'deploy firestore:rules,hosting': 'Unable to deploy to Hosting as there is no Hosting site.',
    },
  });
  const { code, out } = p.launch();
  assert.equal(code, 0, out);
  const { log } = p.state();
  assert.ok(log.includes('login'));
  assert.deepEqual(log.slice(-5), [
    'deploy functions',
    'functions:artifacts:setpolicy',
    'deploy firestore:rules,hosting',
    `hosting:sites:create ${PROJECT}`,
    'deploy firestore:rules,hosting',
  ]);
});
