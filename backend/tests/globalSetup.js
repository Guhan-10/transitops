/**
 * Runs once before the whole suite: (re)creates the test database from schema.sql
 * (the v1 baseline), then applies every migration exactly as `npm run migrate` does.
 */
const mysql = require('mysql2/promise');
const { setup } = require('../scripts/db-setup');

module.exports = async () => {
  require('./env');
  const dbName = process.env.DB_NAME;

  const conn = await mysql.createConnection({
    host:               process.env.DB_HOST || 'localhost',
    port:               Number(process.env.DB_PORT) || 3306,
    user:               process.env.DB_USER,
    password:           process.env.DB_PASSWORD,
    multipleStatements: true,
  });
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await conn.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${dbName}\``);
    await setup(conn); // schema.sql, then every migration: the same path as `npm run db:setup`
  } finally {
    await conn.end();
  }
};
