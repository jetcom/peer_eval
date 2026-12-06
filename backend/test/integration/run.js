#!/usr/bin/env node
/**
 * Integration test runner.
 *
 * Starts the real server against an empty Postgres database, the same way
 * a deployment does (schema push, seed, server.js), then runs every
 * *.test.js in this folder against it over HTTP.
 *
 *   npm test                      from the repo root
 *   npm run test:integration      from backend/
 *
 * Database: set TEST_DATABASE_URL to use an existing local Postgres (CI
 * does). Without it, a throwaway Postgres is started in a temp folder
 * using the initdb/pg_ctl found on this machine, and removed afterwards.
 *
 * The database is wiped before the run, so only a local one is accepted.
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const BACKEND = path.join(__dirname, '..', '..');
const SCHEMA = path.join(BACKEND, 'prisma', 'schema.prisma');
const TEST_SCHEMA = path.join(BACKEND, 'prisma', '.schema.integration.prisma');
const PRISMA_CLI = path.join(BACKEND, 'node_modules', 'prisma', 'build', 'index.js');
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const cleanups = [];
const log = (msg) => console.log(`[integration] ${msg}`);

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${path.basename(cmd)} ${args.join(' ')} failed:\n${res.stdout || ''}${res.stderr || ''}`);
  }
  return res.stdout;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Folder holding initdb and pg_ctl, or null
function findPostgresBin() {
  const dirs = [
    process.env.PG_BIN,
    ...(process.env.PATH || '').split(path.delimiter)
  ].filter(Boolean);
  for (const root of ['/opt/homebrew/opt', '/usr/local/opt', '/usr/lib/postgresql', '/Applications/Postgres.app/Contents/Versions']) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root).sort().reverse()) {
      if (root.endsWith('/opt') && !name.startsWith('postgresql')) continue;
      dirs.push(path.join(root, name, 'bin'));
    }
  }
  return dirs.find(d => fs.existsSync(path.join(d, 'initdb')) && fs.existsSync(path.join(d, 'pg_ctl'))) || null;
}

async function startThrowawayPostgres() {
  const bin = findPostgresBin();
  if (!bin) {
    throw new Error(
      'No Postgres found. Install it (brew install postgresql@16), or set ' +
      'TEST_DATABASE_URL to a local database the tests may wipe.'
    );
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'peereval-it-'));
  const port = await freePort();
  log(`starting a throwaway Postgres on port ${port}`);
  run(path.join(bin, 'initdb'), ['-D', dir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync']);
  run(path.join(bin, 'pg_ctl'), [
    '-D', dir, '-w', '-l', path.join(dir, 'postgres.log'),
    '-o', `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off`,
    'start'
  ]);
  cleanups.push(() => {
    spawnSync(path.join(bin, 'pg_ctl'), ['-D', dir, '-m', 'immediate', 'stop']);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return `postgresql://postgres@127.0.0.1:${port}/postgres`;
}

async function wipe(databaseUrl) {
  const { Client } = require(path.join(BACKEND, 'node_modules', 'pg'));
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.end();
}

async function waitForServer(baseUrl, child) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('The server exited while starting');
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch (err) { /* not listening yet */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('The server did not answer /api/health within 30 seconds');
}

// Refuses to run tests against a server that could reach real services
async function assertIsolated(baseUrl) {
  const res = await fetch(`${baseUrl}/api/test-isolation`);
  const state = res.ok ? await res.json() : null;
  if (!state || state.email || state.storage) {
    throw new Error(`The test server is not isolated (email or file storage is configured): ${JSON.stringify(state)}`);
  }
}

async function main() {
  let databaseUrl = process.env.TEST_DATABASE_URL;
  if (databaseUrl) {
    const host = new URL(databaseUrl).hostname;
    if (!LOCAL_HOSTS.has(host)) {
      throw new Error(`TEST_DATABASE_URL points at ${host}. The tests wipe their database, so only a local one is accepted.`);
    }
  } else {
    databaseUrl = await startThrowawayPostgres();
  }

  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    NODE_ENV: 'test',
    JWT_SECRET: 'integration-test-secret',
    FRONTEND_URL: 'http://localhost:3002',
    MAINTENANCE_MODE: '',
    SSO_ENABLED: ''
  };
  // Nothing may leave the machine: no email, no file storage. The keys are
  // set to empty rather than removed, because Prisma fills any variable
  // that is missing from backend/.env, which on a developer's machine can
  // hold real credentials.
  for (const key of [
    'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'EMAIL_FROM',
    'AWS_ENDPOINT_URL', 'AWS_S3_BUCKET_NAME', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_REGION',
    'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_REGION',
    'SSO_ENTRY_POINT', 'SSO_ISSUER', 'SSO_IDP_CERT', 'SSO_CALLBACK_URL'
  ]) {
    env[key] = '';
  }

  log('wiping the test database');
  await wipe(databaseUrl);

  // The committed schema names sqlite as its provider and deployments
  // rewrite it in place; work on a copy so the working tree stays clean.
  fs.writeFileSync(
    TEST_SCHEMA,
    fs.readFileSync(SCHEMA, 'utf8').replace(/provider\s*=\s*["']sqlite["']/, 'provider = "postgresql"')
  );
  cleanups.push(() => fs.rmSync(TEST_SCHEMA, { force: true }));
  // Leave the local Prisma client as it was found (CI machines are discarded)
  if (!process.env.CI) {
    cleanups.push(() => spawnSync(process.execPath, [PRISMA_CLI, 'generate', '--schema', SCHEMA], { cwd: BACKEND, env: process.env }));
  }

  log('pushing the schema and seeding');
  run(process.execPath, [PRISMA_CLI, 'db', 'push', '--schema', TEST_SCHEMA, '--accept-data-loss'], { cwd: BACKEND, env });
  run(process.execPath, ['prisma/seed.js'], { cwd: BACKEND, env });

  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverLog = path.join(os.tmpdir(), `peereval-it-server-${process.pid}.log`);
  const out = fs.openSync(serverLog, 'w');
  log(`starting the server on port ${port}`);
  const server = spawn(process.execPath, ['server.js'], {
    cwd: BACKEND,
    env: { ...env, PORT: String(port) },
    stdio: ['ignore', out, out]
  });
  cleanups.push(() => { server.kill(); });

  let failed = false;
  try {
    await waitForServer(baseUrl, server);
    await assertIsolated(baseUrl);

    const only = process.argv.slice(2);
    const files = fs.readdirSync(__dirname)
      .filter(f => f.endsWith('.test.js'))
      .filter(f => only.length === 0 || only.some(o => f.includes(o)))
      .sort()
      .map(f => path.join(__dirname, f));
    log(`running ${files.length} test file(s)`);
    const tests = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
      cwd: BACKEND,
      env: { ...env, TEST_BASE_URL: baseUrl },
      stdio: 'inherit'
    });
    failed = tests.status !== 0;
  } catch (err) {
    failed = true;
    console.error(err.message);
  }

  if (failed) {
    const lines = fs.readFileSync(serverLog, 'utf8').trim().split('\n');
    console.error(`\n[integration] FAILED. Last lines of the server log (${serverLog}):`);
    console.error(lines.slice(-40).join('\n'));
  } else {
    fs.rmSync(serverLog, { force: true });
    log('all passed');
  }
  return failed ? 1 : 0;
}

function cleanup() {
  while (cleanups.length) {
    try { cleanups.pop()(); } catch (err) { /* keep cleaning up */ }
  }
}

process.on('SIGINT', () => { cleanup(); process.exit(130); });
main()
  .catch(err => { console.error(`[integration] ${err.message}`); return 1; })
  .then(code => { cleanup(); process.exit(code); });
