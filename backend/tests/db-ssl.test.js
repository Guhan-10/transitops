/**
 * TLS settings for managed MySQL (db-ssl.js): the server is always verified, and the
 * provider's CA can be given as a file path or as the certificate text.
 */
const fs   = require('fs');
const os   = require('os');
const path = require('path');
const { sslOptions } = require('../db-ssl');

const PEM = '-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----\n';

test('TLS is off unless DB_SSL=true', () => {
  expect(sslOptions({})).toBeUndefined();
  expect(sslOptions({ DB_SSL: 'false', DB_SSL_CA: PEM })).toBeUndefined();
});

test('DB_SSL=true verifies the server, with the system CAs when no DB_SSL_CA is set', () => {
  expect(sslOptions({ DB_SSL: 'true' })).toEqual({ rejectUnauthorized: true, ca: undefined });
});

test('DB_SSL_CA can be the certificate text, including one-line text with \\n', () => {
  expect(sslOptions({ DB_SSL: 'true', DB_SSL_CA: PEM }).ca).toBe(PEM.trim());
  expect(sslOptions({ DB_SSL: 'true', DB_SSL_CA: PEM.replace(/\n/g, '\\n') }).ca).toBe(PEM.trim());
});

test('DB_SSL_CA can be a file path (the ca.pem downloaded from the provider)', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')), 'ca.pem');
  fs.writeFileSync(file, PEM);
  expect(sslOptions({ DB_SSL: 'true', DB_SSL_CA: file })).toEqual({ rejectUnauthorized: true, ca: PEM });
});

test('a missing file is a clear error, not a silent fallback', () => {
  expect(() => sslOptions({ DB_SSL: 'true', DB_SSL_CA: './no-such-ca.pem' })).toThrow(/DB_SSL_CA: no certificate file at/);
});
