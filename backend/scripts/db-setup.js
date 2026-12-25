/**
 * Prepares an empty database (e.g. a new managed MySQL for the live demo) with Node alone,
 * no mysql client needed:
 *
 *   npm run db:setup     load schema.sql (the v1 baseline) if the tables don't exist yet,
 *                        then apply every pending migration. Safe to run again.
 *
 * Uses DB_* (and DB_SSL / DB_SSL_CA) from backend/.env, against the database named in DB_NAME.
 */
const fs   = require('fs');
const path = require('path');
const { migrate, connect } = require('./migrate');

const SCHEMA = path.join(__dirname, '..', '..', 'schema.sql');

/** schema.sql creates and USEs `transitops`; strip those so it loads into whichever database is current. */
function baselineSql() {
  return fs.readFileSync(SCHEMA, 'utf8')
    .replace(/^\s*CREATE DATABASE[\s\S]*?;\s*$/m, '')
    .replace(/^\s*USE\s+\w+\s*;\s*$/m, '');
}

// conn: multipleStatements, already using the target database.
async function setup(conn, { log = () => {} } = {}) {
  const [[{ n }]] = await conn.query(
    "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'");
  const loadedBaseline = !n;
  if (loadedBaseline) {
    log('Loading schema.sql (v1 baseline) …');
    await conn.query(baselineSql());
  }
  const ran = await migrate(conn, { log });
  return { loadedBaseline, migrations: ran };
}

if (require.main === module) {
  (async () => {
    const conn = await connect();
    try {
      const { loadedBaseline, migrations } = await setup(conn, { log: console.log });
      console.log(`${process.env.DB_NAME}: ${loadedBaseline ? 'baseline loaded' : 'baseline already there'}, ` +
        `${migrations.length} migration(s) applied. Next, for the live demo: npm run seed:reference -- --reset`);
    } finally {
      await conn.end();
    }
  })().catch(err => { console.error(err.message); process.exit(1); });
}

module.exports = { setup, baselineSql };
