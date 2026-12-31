const mysql = require('mysql2/promise');
const { sslOptions } = require('./db-ssl');

const pool = mysql.createPool({
  host:               process.env.DB_HOST     || 'localhost',
  port:               Number(process.env.DB_PORT) || 3306,
  user:               process.env.DB_USER,
  password:           process.env.DB_PASSWORD,
  database:           process.env.DB_NAME     || 'transitops',
  waitForConnections: true,
  connectionLimit:    10,
  queueLimit:         0,
  // DATE columns (licence expiry, fuel and expense dates) are calendar days, not instants:
  // return them as 'YYYY-MM-DD'. As JS Dates they became local midnight, which JSON wrote
  // as the previous day in UTC (26 Nov showed as 25 Nov in India).
  dateStrings:        ['DATE'],
  // Timestamps (created_at, dispatched_at, closed_at …) are stored and read as UTC, whatever
  // time zone the server or MySQL host uses; the browser shows them in local time.
  timezone:           'Z',
  // Managed MySQL hosts require TLS: DB_SSL=true, plus DB_SSL_CA (file path or PEM text)
  // if the provider uses its own certificate authority. See db-ssl.js.
  ssl:                sslOptions(),
});

// NOW() and CURRENT_TIMESTAMP follow the session time zone: pin it to UTC to match `timezone`.
pool.pool.on('connection', conn => conn.query("SET time_zone = '+00:00'"));

module.exports = pool;
