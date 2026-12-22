import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { databaseConnection } from './database-connection.mjs';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
const databaseUrl = databaseConnection(process.env.DATABASE_URL, {
  migration: true, directUrl: process.env.DIRECT_DATABASE_URL,
});
console.info('Deploying migrations using a direct database connection (credentials hidden).');
const require = createRequire(import.meta.url);
const prismaBin = require.resolve('prisma/build/index.js');

function runMigrateOnce() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [prismaBin, 'migrate', 'deploy'], {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    child.on('error', () => {
      console.error('Could not start Prisma migration command.');
      resolve(1);
    });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

// Neon serverless computes suspend when idle; retry transient P1001 wake-up failures automatically.
const maxAttempts = 3;
let exitCode = 1;
for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  exitCode = await runMigrateOnce();
  if (exitCode === 0) break;
  if (attempt < maxAttempts) {
    console.warn(`Migration attempt ${attempt} failed (Neon compute may be waking up). Retrying in 3s...`);
    await new Promise((r) => setTimeout(r, 3_000));
  }
}
process.exitCode = exitCode;
