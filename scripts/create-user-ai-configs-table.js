/**
 * Creates user_ai_configs if missing (Postgres) and allows multiple keys per user.
 * Usage (from backend): node scripts/create-user-ai-configs-table.js
 *
 * Uses the same env vars as Nest (DB_NAME, DB_USER, DB_PASSWORD, DB_HOST, DB_PORT).
 */
require('dotenv').config();
const { Sequelize } = require('sequelize');

function env(name, fallback = '') {
  let v = process.env[name];
  if (v === undefined || v === null) return fallback;
  v = String(v).trim();
  if (
    (v.startsWith("'") && v.endsWith("'")) ||
    (v.startsWith('"') && v.endsWith('"'))
  ) {
    v = v.slice(1, -1);
  }
  return v;
}

async function main() {
  const database = env('DB_NAME') || env('DB_DATABASE') || 'find_jobs';
  const username = env('DB_USER') || env('DB_USERNAME') || 'postgres';
  const password = env('DB_PASSWORD');
  const host = env('DB_HOST', 'localhost');
  const port = Number(env('DB_PORT') || 5432);
  const sslRequired =
    env('DB_SSL', '').toLowerCase() === 'true' ||
    /\.aivencloud\.com$/i.test(host) ||
    env('DB_HOST', '').includes('aiven');

  const sequelize = new Sequelize(database, username, password, {
    host,
    port,
    dialect: 'postgres',
    logging: console.log,
    dialectOptions: sslRequired
      ? { ssl: { require: true, rejectUnauthorized: false } }
      : {},
  });

  await sequelize.authenticate();
  console.log('Connected to', database, 'as', username);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS user_ai_configs (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ai_provider SMALLINT NOT NULL,
      key_name VARCHAR(80) NOT NULL DEFAULT '',
      api_model VARCHAR(120) NOT NULL,
      api_key TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await sequelize.query(`
    ALTER TABLE user_ai_configs ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT false;
  `).catch(() => undefined);
  await sequelize.query(`
    ALTER TABLE user_ai_configs ADD COLUMN IF NOT EXISTS key_name VARCHAR(80) NOT NULL DEFAULT '';
  `).catch(() => undefined);
  await sequelize.query(`
    UPDATE user_ai_configs
    SET key_name = TRIM(
      CONCAT(
        CASE WHEN ai_provider = 2 THEN 'Gemini' ELSE 'OpenAI' END,
        ' · ',
        LEFT(api_model, 60)
      )
    )
    WHERE COALESCE(TRIM(key_name), '') = '';
  `).catch(() => undefined);
  await sequelize.query(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        WHERE t.relname = 'user_ai_configs'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND (
            SELECT a.attname
            FROM pg_attribute a
            WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1]
          ) = 'user_id'
      LOOP
        EXECUTE format('ALTER TABLE user_ai_configs DROP CONSTRAINT %I', r.conname);
        RAISE NOTICE 'Dropped constraint %', r.conname;
      END LOOP;
    END $$;
  `);

  const [rows] = await sequelize.query(`
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'user_ai_configs'
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1;
  `);
  if (rows.length) {
    console.warn('Unique constraints still on user_ai_configs:', rows);
    process.exitCode = 1;
  } else {
    console.log('user_ai_configs ready — multiple keys per user allowed');
  }

  await sequelize.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
