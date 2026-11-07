/**
 * One-time migration script: add auth_method, google_sub, nullable password_hash.
 * Run from backend folder: node scripts/add-user-auth-columns.js
 *
 * Loads backend/.env (simple parser). Requires: pg (already a backend dependency).
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) {
    console.warn('No .env found at', envPath, '- using process.env only');
    return;
  }
  const text = fs.readFileSync(envPath, 'utf8');
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    let key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith("'") && val.endsWith("'")) ||
      (val.startsWith('"') && val.endsWith('"'))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

async function columnExists(client, columnName) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = $1`,
    [columnName],
  );
  return rows.length > 0;
}

async function main() {
  loadEnvFile();

  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT) || 5432;
  const database = process.env.DB_NAME || 'find_jobs';
  const user = process.env.DB_USER || 'postgres';
  const password = process.env.DB_PASSWORD || 'postgres';
  const useSsl =
    String(process.env.DB_SSL || '').toLowerCase() === 'true' ||
    host.includes('amazonaws.com') ||
    host.includes('aivencloud.com');

  const client = new Client({
    host,
    port,
    database,
    user,
    password,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  });

  await client.connect();
  console.log('Connected to', host, database);

  try {
    if (!(await columnExists(client, 'auth_method'))) {
      await client.query(`
        ALTER TABLE users
        ADD COLUMN auth_method VARCHAR(20) NOT NULL DEFAULT 'local';
      `);
      console.log('Added column auth_method');
    } else {
      console.log('Column auth_method already exists — skip');
    }

    if (!(await columnExists(client, 'google_sub'))) {
      await client.query(`
        ALTER TABLE users
        ADD COLUMN google_sub VARCHAR(255) NULL;
      `);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique
        ON users (google_sub)
        WHERE google_sub IS NOT NULL;
      `);
      console.log('Added column google_sub + partial unique index');
    } else {
      console.log('Column google_sub already exists — skip');
    }

    await client.query(`
      ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
    `);
    console.log('password_hash is now nullable (ok if already nullable)');

    await client.query(`
      UPDATE users SET auth_method = 'local'
      WHERE auth_method IS NULL OR auth_method = '';
    `);
  } finally {
    await client.end();
  }

  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
