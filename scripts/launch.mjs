#!/usr/bin/env node
// Puts EasyBook online, or updates it. Run from the project folder:
//
//   node scripts/launch.mjs
//
// Safe to run again at any time: each step checks what is already done, and
// existing pass-signing keys are reused, never replaced. Uses only Node
// built-ins, because it runs before the packages are installed.
import { spawn } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...parts) => path.join(ROOT, ...parts);
const readJson = (file) => JSON.parse(readFileSync(at(file), 'utf8'));

const SECRET = 'QR_SIGNING_PRIVATE_KEY';
const PUBLIC_VAR = 'VITE_QR_PUBLIC_KEY';
const ENV_FILE = '.env.production.local';
const REGION = 'us-central1';
const FIREBASE_CLI = at('node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js');
const RERUN = 'Then run this again: node scripts/launch.mjs';

const { apiKey, projectId, firestoreDatabaseId } = readJson('firebase-applet-config.json');
const consoleUrl = (page) => `https://console.firebase.google.com/project/${projectId}/${page}`;

/** An expected problem, explained to the person running this. */
class Stop extends Error {}

// ---------- Running commands ----------

/** Runs a command. `show` prints its output as it goes; the output is returned either way. */
function run(command, args, { show = false, input, env, shell = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      shell,
      env: { ...process.env, ...env },
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => {
      stdout += d;
      if (show) process.stdout.write(d);
    });
    child.stderr.setEncoding('utf8').on('data', (d) => {
      stderr += d;
      if (show) process.stderr.write(d);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ ok: code === 0, stdout, output: `${stdout}\n${stderr}` }));
    if (input !== undefined) {
      child.stdin.on('error', () => {}); // the exit code reports a child that quit early
      child.stdin.end(input);
    }
  });
}

/** npm and npx are .cmd files on Windows, which only start through a shell. Fixed text only. */
const runShell = (line, options) => run(line, [], { ...options, shell: true });

const firebase = (args, options) =>
  run(process.execPath, [FIREBASE_CLI, ...args, '--project', projectId, '--non-interactive'], options);

/** Runs a Firebase command that needs the person at the keyboard. */
function firebaseInteractive(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [FIREBASE_CLI, ...args], { cwd: ROOT, stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => resolve(code === 0));
  });
}

/** Runs a Firebase command with --json. */
async function firebaseJson(args) {
  const { stdout, output } = await firebase([...args, '--json']);
  try {
    const reply = JSON.parse(stdout.slice(stdout.indexOf('{')));
    return { ok: reply.status === 'success', result: reply.result, error: String(reply.error ?? '') };
  } catch {
    return { ok: false, error: output.trim() };
  }
}

// ---------- Explaining failures ----------

const KNOWN_PROBLEMS = [
  [
    /Blaze|billing account|billing.{0,40}(disabled|not enabled|must be enabled)/i,
    `Firebase says this project is not on the Blaze plan, which the booking functions need.\n` +
      `Upgrade here: ${consoleUrl('usage/details')}\nIf you upgraded just now, wait a few minutes.`,
  ],
  [
    /credentials are no longer valid|login --reauth|Failed to authenticate|invalid_grant|Authentication Error|HTTP Error: 401/i,
    'Your Firebase sign-in has expired.\nSign in again with: node scripts/launch.mjs --sign-in',
  ],
  [
    /PERMISSION_DENIED|does not have permission|Permissions? denied|HTTP Error: 403/i,
    `Your Google account is not allowed to do this in the Firebase project ${projectId}.\n` +
      'Use the account that owns the project. To change account: node scripts/launch.mjs --sign-in\n' +
      'If you are the owner and turned something on just now, wait a few minutes.',
  ],
  [
    /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network (error|timeout)|Failed to make request|ConnectionRefused/i,
    'The internet connection dropped or something blocked it. Check the connection.',
  ],
  [
    /EPERM|EBUSY|EACCES/,
    'Another program is using the project files. Close the running app and your code editor.',
  ],
  [/ENOSPC/, 'The disk is full. Free some space.'],
  [
    /Timed out waiting for API|service agent|has not been used in project|Quota exceeded|HTTP Error: (429|503)/i,
    'Firebase is still setting things up, or is busy. This is common the first time. Wait five minutes.',
  ],
];

function stopFor(what, output) {
  const text = output.trim();
  // The closing "Error: ..." says why it failed; earlier warnings may be about something else.
  const closing = text.slice(Math.max(0, text.lastIndexOf('\nError:')));
  const fix = [closing, text].map((t) => KNOWN_PROBLEMS.find(([pattern]) => pattern.test(t))?.[1]).find(Boolean);
  const details = text.split(/\r?\n/).filter((l) => l.trim()).slice(-8).join('\n');
  return new Stop([what, fix, `Error details:\n${details}`, RERUN].filter(Boolean).join('\n\n'));
}

// ---------- Steps ----------

function checkComputer() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const supported = (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22;
  if (!supported) {
    throw new Stop(
      `Your Node.js is version ${process.versions.node}, which is too old.\n` +
        `Install the LTS version from https://nodejs.org, then open a new terminal window.\n\n${RERUN}`
    );
  }
}

async function installPackages() {
  // The app is locked with bun.lock; npm cannot install it. npx fetches Bun if it is missing.
  const bun = (await runShell('bun --version')).ok ? 'bun' : 'npx --yes bun@1';
  const app = await runShell(`${bun} install --frozen-lockfile`, { show: true });
  if (!app.ok || !existsSync(FIREBASE_CLI)) throw stopFor("The app's packages could not be installed.", app.output);
  const functions = await runShell('npm --prefix functions ci --no-audit --no-fund', { show: true });
  if (!functions.ok) throw stopFor("The booking functions' packages could not be installed.", functions.output);
}

async function checkSignIn() {
  const accounts = await firebaseJson(['login:list']);
  if (!accounts.ok || !accounts.result?.length) {
    console.log('A browser window will open. Sign in with the Google account that owns the Firebase project.');
    if (!(await firebaseInteractive(['login']))) throw new Stop(`You are not signed in to Firebase.\n\n${RERUN}`);
  }
  const projects = await firebaseJson(['projects:list']);
  if (!projects.ok) throw stopFor('Your Firebase projects could not be read.', projects.error);
  if (!projects.result.some((p) => p.projectId === projectId)) {
    throw new Stop(
      `The Google account you are signed in with cannot see the Firebase project ${projectId}.\n` +
        `Sign in with the account that owns it: node scripts/launch.mjs --sign-in\n\n${RERUN}`
    );
  }
}

/** Asks the live project to sign in an address that has no account, which shows whether sign-in is on. */
async function checkEmailSignIn() {
  let code;
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'launch-check@example.com', password: 'launch-check', returnSecureToken: false }),
    });
    code = String((await res.json()).error?.message ?? '');
  } catch (err) {
    throw stopFor('Firebase could not be reached.', `${err?.cause?.code ?? ''} network error`);
  }
  if (/OPERATION_NOT_ALLOWED|PASSWORD_LOGIN_DISABLED|CONFIGURATION_NOT_FOUND/.test(code)) {
    throw new Stop(
      `Email sign-in is off, so nobody could sign up.\n` +
        `Open ${consoleUrl('authentication/providers')}\n` +
        `Choose Email/Password, turn on the first switch and save.\n\n${RERUN}`
    );
  }
  if (!/INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_PASSWORD/.test(code)) {
    console.log(`Could not tell whether email sign-in is on (${code || 'no answer'}). Carrying on.`);
    console.log(`Check it yourself: ${consoleUrl('authentication/providers')}`);
  }
}

/** The public key, as the app stores it, for a private key in either form the functions accept. */
function publicKeyFor(secret) {
  const seed = Buffer.from(secret, 'base64url');
  if (!secret.startsWith('-----BEGIN') && seed.length !== 32) throw new Error('not a signing key');
  const key = secret.startsWith('-----BEGIN')
    ? createPrivateKey(secret)
    : createPrivateKey({
        key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
        format: 'der',
        type: 'pkcs8',
      });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('not a signing key');
  return createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
}

/** Reads the stored private key and returns its public half. The private key is never printed. */
async function readStoredPublicKey() {
  const { ok, stdout, output } = await firebase(['functions:secrets:access', SECRET]);
  if (!ok) throw stopFor('The stored QR key could not be read. Nothing was changed.', output);
  const secret =
    stdout.match(/-----BEGIN [\s\S]+?-----END [A-Z ]+-----/)?.[0] ??
    stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ??
    '';
  try {
    return publicKeyFor(secret);
  } catch {
    throw new Stop(
      `The secret ${SECRET} in Firebase is not a valid QR key. Nothing was changed.\n` +
        'Ask in the project chat before replacing it: passes already given out may depend on it.'
    );
  }
}

const envPath = at(ENV_FILE);

function readLocalPublicKey() {
  if (!existsSync(envPath)) return '';
  const line = readFileSync(envPath, 'utf8').match(new RegExp(`^\\s*${PUBLIC_VAR}\\s*=(.*)$`, 'm'));
  return line ? line[1].trim().replace(/^(['"])(.*)\1$/, '$2') : '';
}

function writeLocalPublicKey(publicKey) {
  const others = existsSync(envPath)
    ? readFileSync(envPath, 'utf8')
        .split(/\r?\n/)
        .filter((l) => l.trim() && !new RegExp(`^\\s*${PUBLIC_VAR}\\s*=`).test(l))
    : [];
  writeFileSync(envPath, [...others, `${PUBLIC_VAR}=${publicKey}`, ''].join('\n'));
}

/**
 * Makes sure Firebase holds the private key and this folder holds the matching
 * public key. New keys are made only when Firebase confirms there never was
 * one, because replacing a key makes every pass already given out invalid.
 */
async function prepareKeys() {
  const local = readLocalPublicKey();
  const stored = await firebaseJson(['functions:secrets:get', SECRET]);
  const missing = !stored.ok && /HTTP Error: 404, Secret .*not found/i.test(stored.error);
  if (!stored.ok && !missing) {
    throw stopFor('Firebase could not say whether QR keys already exist. Nothing was changed.', stored.error);
  }
  if (stored.ok && !Array.isArray(stored.result?.secrets)) {
    throw stopFor('Firebase gave an unexpected answer about the QR keys. Nothing was changed.', 'Unexpected reply.');
  }

  let publicKey;
  if (stored.ok && stored.result.secrets.length > 0) {
    publicKey = await readStoredPublicKey();
    if (local && local !== publicKey) {
      throw new Stop(
        `The QR key in ${ENV_FILE} does not match the one stored in Firebase. Nothing was changed.\n` +
          `If no passes have been given out yet, delete the ${PUBLIC_VAR} line from ${ENV_FILE}.\n` +
          `If people already have passes, ask in the project chat first.\n\n${RERUN}`
      );
    }
    console.log('Using the QR keys you already have.');
  } else {
    if (local) {
      throw new Stop(
        `${ENV_FILE} has a public QR key, but Firebase has no private key to go with it. Nothing was changed.\n` +
          `If you still have the private key, store it with: npx firebase functions:secrets:set ${SECRET}\n` +
          `If not, and no passes have been given out yet, delete the ${PUBLIC_VAR} line from ${ENV_FILE}.\n\n${RERUN}`
      );
    }
    const seed = generateKeyPairSync('ed25519')
      .privateKey.export({ format: 'der', type: 'pkcs8' })
      .subarray(-32)
      .toString('base64url');
    // Firebase first: if this stops halfway, the next run finds the key there and finishes the job.
    const saved = await firebase(['functions:secrets:set', SECRET, '--data-file', '-'], { input: seed });
    if (!saved.ok) throw stopFor('The new QR key could not be stored in Firebase.', saved.output.replaceAll(seed, '***'));
    publicKey = await readStoredPublicKey();
    if (publicKey !== publicKeyFor(seed)) throw new Stop(`Firebase stored a different QR key than expected.\n\n${RERUN}`);
    console.log('Created new QR keys. The private one is stored only in Firebase.');
  }
  if (local !== publicKey) writeLocalPublicKey(publicKey);
  return publicKey;
}

function distContains(text) {
  const dir = at('dist', 'assets');
  return existsSync(dir) && readdirSync(dir).some((f) => f.endsWith('.js') && readFileSync(path.join(dir, f), 'utf8').includes(text));
}

async function buildApp(publicKey) {
  const build = await runShell('npm run build', { show: true, env: { [PUBLIC_VAR]: publicKey } });
  if (!build.ok) throw stopFor('The app could not be built.', build.output);
  if (!distContains(publicKey)) throw new Stop('The built app is missing its QR key, so it could not check passes. Nothing was deployed.');
}

/** The functions' settings file. The deploy cannot ask for them, so they have to be there. */
function writeFunctionSettings() {
  const file = at('functions', `.env.${projectId}`);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (/^\s*FIRESTORE_DATABASE_ID\s*=/m.test(current)) return;
  const gap = current && !current.endsWith('\n') ? '\n' : '';
  writeFileSync(file, `${current}${gap}FIRESTORE_DATABASE_ID=${firestoreDatabaseId}\n`);
}

async function deployFunctions() {
  writeFunctionSettings();
  const deploy = await firebase(['deploy', '--only', 'functions'], { show: true });
  if (deploy.ok) return;
  // The first deploy reports this as an error although the functions are live.
  if (/successfully deployed but could not set up cleanup policy/i.test(deploy.output)) {
    const policy = await firebase(['functions:artifacts:setpolicy', '--location', REGION, '--force'], { show: true });
    if (!policy.ok) console.log('Old build files will not be cleaned up automatically, which may cost a few cents a month.');
    return;
  }
  throw stopFor('The booking functions could not be deployed. The website and database rules were not changed.', deploy.output);
}

async function deploySite() {
  const deploy = () => firebase(['deploy', '--only', 'firestore:rules,hosting'], { show: true });
  let result = await deploy();
  if (!result.ok && /there is no Hosting site/i.test(result.output)) {
    const site = await firebase(['hosting:sites:create', projectId], { show: true });
    if (!site.ok) throw stopFor('The web address could not be created.', site.output);
    result = await deploy();
  }
  if (!result.ok) throw stopFor('The website and database rules could not be deployed.', result.output);
}

// ---------- Main ----------

async function main() {
  const flags = process.argv.slice(2);
  if (flags.some((f) => f !== '--sign-in')) throw new Stop('Usage: node scripts/launch.mjs [--sign-in]');

  let publicKey;
  const steps = [
    ['Checking this computer', checkComputer],
    ['Installing packages', installPackages],
    ...(flags.includes('--sign-in')
      ? [['Signing in to Firebase', async () => {
          if (!(await firebaseInteractive(['login', '--reauth']))) throw new Stop(`You are not signed in to Firebase.\n\n${RERUN}`);
        }]]
      : []),
    ['Checking your Firebase account', checkSignIn],
    ['Checking that email sign-in is on', checkEmailSignIn],
    ['Preparing the QR pass keys', async () => (publicKey = await prepareKeys())],
    ['Building the app', () => buildApp(publicKey)],
    ['Deploying the booking functions (the first time takes several minutes)', deployFunctions],
    ['Deploying the website and database rules', deploySite],
  ];
  for (const [i, [title, step]] of steps.entries()) {
    console.log(`\n[${i + 1}/${steps.length}] ${title}`);
    await step();
  }

  console.log(`
EasyBook is online: https://${projectId}.web.app

If this is the first time:
1. Sign up on the site with your own email.
2. Open ${consoleUrl(`firestore/databases/${firestoreDatabaseId}/data/users`)}
   Open your entry, change "role" to ADMIN, and reload the site.
3. Try everything with a second account before you share the link.`);
}

main().catch((err) => {
  console.error(`\nSTOPPED: ${err instanceof Stop ? err.message : `Something unexpected went wrong.\n${err?.stack ?? err}`}`);
  process.exitCode = 1;
});
