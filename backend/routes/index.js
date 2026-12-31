/**
 * Every API router and the path it is mounted on. app.js mounts these, and
 * tests/permissions.test.js walks them to check every route is in the permission matrix.
 */
module.exports = [
  ['/api/auth',        require('./auth')],
  ['/api/demo',        require('./demo')],
  ['/api/vehicles',    require('./vehicles')],
  ['/api/drivers',     require('./drivers')],
  ['/api/trips',       require('./trips')],
  ['/api/maintenance', require('./maintenance')],
  ['/api/fuel-logs',   require('./fuel')],
  ['/api/expenses',    require('./expenses')],
  ['/api/reports',     require('./reports')],
  ['/api/users',       require('./users')],
  ['/api/invites',     require('./invites')],
  ['/api/requests',    require('./requests')],
  ['/api/audit',       require('./audit')],
];
