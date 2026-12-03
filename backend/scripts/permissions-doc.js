/**
 * Writes the permission matrix from permissions.js into docs/PERMISSIONS.md
 * (between the BEGIN/END markers) and into frontend/src/generated/permissions.json,
 * which the frontend uses for the role-aware menu. Run after changing the matrix:
 *   npm run permissions:doc
 * tests/permissions.test.js fails if either file is out of date.
 */
const fs   = require('fs');
const path = require('path');
const { ROLES, PERMISSIONS } = require('../permissions');

const DOC   = path.join(__dirname, '..', '..', 'docs', 'PERMISSIONS.md');
const JSON_OUT = path.join(__dirname, '..', '..', 'frontend', 'src', 'generated', 'permissions.json');
const BEGIN = '<!-- BEGIN GENERATED MATRIX -->';
const END   = '<!-- END GENERATED MATRIX -->';
const HEAD  = { FleetManager: 'Fleet Manager', Driver: 'Driver', SafetyOfficer: 'Safety Officer', FinancialAnalyst: 'Financial Analyst' };

function renderMatrix() {
  const lines = [
    `| Endpoint | ${ROLES.map(r => HEAD[r]).join(' | ')} | Action |`,
    `|---|${ROLES.map(() => ':---:').join('|')}|---|`,
  ];
  for (const [key, entry] of Object.entries(PERMISSIONS)) {
    const cells = ROLES.map(r => entry.public ? 'public' : entry.roles.includes(r) ? '✅' : '—');
    lines.push(`| \`${key}\` | ${cells.join(' | ')} | ${entry.action} |`);
  }
  return `${BEGIN}\n${lines.join('\n')}\n${END}`;
}

// { "GET /api/vehicles": ["FleetManager", ...], ... } for protected endpoints only
function renderJson() {
  const matrix = {};
  for (const [key, entry] of Object.entries(PERMISSIONS)) {
    if (!entry.public) matrix[key] = entry.roles;
  }
  return `${JSON.stringify(matrix, null, 2)}\n`;
}

function currentJson() {
  return fs.existsSync(JSON_OUT) ? fs.readFileSync(JSON_OUT, 'utf8') : '';
}

function currentDoc() {
  return fs.readFileSync(DOC, 'utf8');
}

function withMatrix(doc) {
  const start = doc.indexOf(BEGIN);
  const end   = doc.indexOf(END);
  if (start === -1 || end === -1) throw new Error(`${DOC} is missing the generated-matrix markers`);
  return doc.slice(0, start) + renderMatrix() + doc.slice(end + END.length);
}

if (require.main === module) {
  fs.writeFileSync(DOC, withMatrix(currentDoc()));
  fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true });
  fs.writeFileSync(JSON_OUT, renderJson());
  console.log(`Updated ${path.relative(process.cwd(), DOC)} and ${path.relative(process.cwd(), JSON_OUT)}`);
}

module.exports = { renderMatrix, currentDoc, withMatrix, renderJson, currentJson };
