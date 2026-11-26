/**
 * Role-based access control middleware factory.
 * Usage: router.post('/', requireRole(['FleetManager'], 'add vehicles'), handler)
 * Routes normally get it through permit() in permissions.js, which reads the matrix.
 */
const LABELS = {
  FleetManager:     'Fleet Manager',
  Driver:           'Driver',
  SafetyOfficer:    'Safety Officer',
  FinancialAnalyst: 'Financial Analyst',
};

const label = role => LABELS[role] || role;

function requireRole(roles, action = 'do this') {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: `A ${label(req.user.role)} can't ${action}. Only ${roles.map(label).join(' or ')} can.`,
      });
    }
    next();
  };
}

module.exports = requireRole;
