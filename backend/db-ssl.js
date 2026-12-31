const fs   = require('fs');
const path = require('path');

/**
 * TLS options for managed MySQL. DB_SSL=true turns TLS on, always verifying the server.
 * If the provider signs with its own certificate authority (Aiven does: "self-signed
 * certificate in certificate chain"), set DB_SSL_CA to either
 *   - the path of the CA file you downloaded, e.g. DB_SSL_CA=./ca.pem (relative to backend/), or
 *   - the certificate text itself (-----BEGIN CERTIFICATE----- …), e.g. on the hosting dashboard.
 */
function sslOptions(env = process.env) {
  if (env.DB_SSL !== 'true') return undefined;
  // One-line values from a dashboard sometimes arrive with literal "\n" instead of line breaks.
  let ca = (env.DB_SSL_CA || '').replace(/\\n/g, '\n').trim();
  if (ca && !ca.includes('BEGIN CERTIFICATE')) {
    const file = path.resolve(__dirname, ca);
    if (!fs.existsSync(file)) throw new Error(`DB_SSL_CA: no certificate file at ${file}`);
    ca = fs.readFileSync(file, 'utf8');
  }
  return { rejectUnauthorized: true, ca: ca || undefined };
}

module.exports = { sslOptions };
