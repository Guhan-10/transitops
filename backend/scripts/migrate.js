/**
 * Applies the SQL files in backend/migrations, in name order, that have not run yet.
 * Each applied file is recorded in the schema_migrations table, so running this
 * twice is safe.
 *
 *   npm run migrate            apply pending migrations to DB_NAME from backend/.env
 *   npm run migrate -- --status   list applied and pending migrations, change nothing
 *
 * schema.sql is the v1 baseline; a fresh install runs schema.sql, then this.
 */
const fs    = require('fs');
const path  = require('path');
const mysql = require('mysql2/promise');

const DIR = path.join(__dirname, '..', 'migrations');

function migrationFiles() {
  return fs.readdirSync(DIR).filter(f => /^\d{3}_[\w-]+\.sql$/.test(f)).sort();
}

async function appliedMigrations(conn) {
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name       VARCHAR(255) PRIMARY KEY,
    applied_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
  )`);
  const [rows] = await conn.query('SELECT name FROM schema_migrations');
  return new Set(rows.map(r => r.name));
}

// conn must be opened with multipleStatements: true and already USE the target database.
async function migrate(conn, { log = () => {} } = {}) {
  const done = await appliedMigrations(conn);
  const ran  = [];
  for (const file of migrationFiles()) {
    if (done.has(file)) continue;
    log(`Applying ${file} …`);
    await conn.query(fs.readFileSync(path.join(DIR, file), 'utf8'));
    await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
    ran.push(file);
  }
  return ran;
}

async function connect() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  return mysql.createConnection({
    host:               process.env.DB_HOST || 'localhost',
    port:               Number(process.env.DB_PORT) || 3306,
    user:               process.env.DB_USER,
    password:           process.env.DB_PASSWORD,
    database:           process.env.DB_NAME,
    multipleStatements: true,
    ssl:                process.env.DB_SSL === 'true'
      ? { rejectUnauthorized: true, ca: process.env.DB_SSL_CA || undefined }
      : undefined,
  });
}

if (require.main === module) {
  (async () => {
    const conn = await connect();
    try {
      if (process.argv.includes('--status')) {
        const done = await appliedMigrations(conn);
        for (const f of migrationFiles()) console.log(`${done.has(f) ? 'applied ' : 'pending '} ${f}`);
        return;
      }
      const ran = await migrate(conn, { log: console.log });
      console.log(ran.length ? `Done: ${ran.length} migration(s) applied to ${process.env.DB_NAME}.`
                             : `Nothing to do: ${process.env.DB_NAME} is up to date.`);
    } finally {
      await conn.end();
    }
  })().catch(err => { console.error(err.message); process.exit(1); });
}

module.exports = { migrate, migrationFiles, connect };
