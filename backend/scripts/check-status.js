/**
 * Stage 2.4 — finds records whose status contradicts the rest of the data, e.g. a vehicle
 * On Trip with no dispatched trip. v2's rules can't create these; v1 data (status was
 * freely editable) might contain them. Read-only: it lists problems, it fixes nothing.
 *
 *   npm run check:status        exit code 1 if anything is found
 */
const CHECKS = [
  ['Vehicle On Trip with no dispatched trip', `
    SELECT v.id, v.name AS label FROM vehicles v
    WHERE v.status = 'On Trip'
      AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.vehicle_id = v.id AND t.status = 'Dispatched')`],
  ['Vehicle on more than one dispatched trip', `
    SELECT v.id, v.name AS label FROM vehicles v
    WHERE (SELECT COUNT(*) FROM trips t WHERE t.vehicle_id = v.id AND t.status = 'Dispatched') > 1`],
  ['Vehicle on a dispatched trip but not On Trip', `
    SELECT DISTINCT v.id, v.name AS label FROM vehicles v JOIN trips t ON t.vehicle_id = v.id
    WHERE t.status = 'Dispatched' AND v.status <> 'On Trip'`],
  ['Vehicle In Shop with no open maintenance', `
    SELECT v.id, v.name AS label FROM vehicles v
    WHERE v.status = 'In Shop'
      AND NOT EXISTS (SELECT 1 FROM maintenance_logs m WHERE m.vehicle_id = v.id AND m.status = 'Open')`],
  ['Vehicle Available or On Trip with open maintenance', `
    SELECT DISTINCT v.id, v.name AS label FROM vehicles v JOIN maintenance_logs m ON m.vehicle_id = v.id
    WHERE m.status = 'Open' AND v.status IN ('Available', 'On Trip')`],
  ['Driver On Trip with no dispatched trip', `
    SELECT d.id, d.name AS label FROM drivers d
    WHERE d.status = 'On Trip'
      AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.driver_id = d.id AND t.status = 'Dispatched')`],
  ['Driver on more than one dispatched trip', `
    SELECT d.id, d.name AS label FROM drivers d
    WHERE (SELECT COUNT(*) FROM trips t WHERE t.driver_id = d.id AND t.status = 'Dispatched') > 1`],
  ['Driver on a dispatched trip but not On Trip', `
    SELECT DISTINCT d.id, d.name AS label FROM drivers d JOIN trips t ON t.driver_id = d.id
    WHERE t.status = 'Dispatched' AND d.status <> 'On Trip'`],
  ['Archived vehicle still in use', `
    SELECT DISTINCT v.id, v.name AS label FROM vehicles v
    WHERE v.archived_at IS NOT NULL AND (v.status IN ('On Trip', 'In Shop')
      OR EXISTS (SELECT 1 FROM trips t WHERE t.vehicle_id = v.id AND t.status IN ('Draft', 'Dispatched')))`],
  ['Archived driver still in use', `
    SELECT DISTINCT d.id, d.name AS label FROM drivers d
    WHERE d.archived_at IS NOT NULL AND (d.status = 'On Trip'
      OR EXISTS (SELECT 1 FROM trips t WHERE t.driver_id = d.id AND t.status IN ('Draft', 'Dispatched')))`],
];

/** [{ problem, id, label }] — empty when every status agrees with the data. */
async function findProblems(db) {
  const out = [];
  for (const [problem, sql] of CHECKS) {
    const [rows] = await db.query(sql);
    for (const r of rows) out.push({ problem, id: r.id, label: r.label });
  }
  return out;
}

if (require.main === module) {
  const pool = require('../db');
  findProblems(pool)
    .then(problems => {
      if (!problems.length) console.log('All vehicle and driver statuses agree with trips and maintenance.');
      for (const p of problems) console.log(`${p.problem}: #${p.id} ${p.label}`);
      process.exitCode = problems.length ? 1 : 0;
    })
    .catch(err => { console.error(err.message); process.exitCode = 2; })
    .finally(() => pool.end());
}

module.exports = { findProblems, CHECKS };
