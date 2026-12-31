/**
 * Invite links (Stage 4.1). The raw token is returned once, when the invite is made; the
 * database keeps only its SHA-256, so a leaked database can't be used to join the fleet.
 */
const crypto = require('crypto');

const INVITE_DAYS = Number(process.env.INVITE_DAYS) || 7;

const newToken  = () => crypto.randomBytes(32).toString('base64url');
const hashToken = token => crypto.createHash('sha256').update(String(token)).digest('hex');

// Status is worked out by MySQL so "expired" uses one clock (the database's).
const STATUS_SQL = `CASE WHEN i.accepted_at IS NOT NULL THEN 'Accepted'
                         WHEN i.revoked_at  IS NOT NULL THEN 'Revoked'
                         WHEN i.expires_at <= NOW()     THEN 'Expired'
                         ELSE 'Pending' END`;

const INVITE_SQL = `
  SELECT i.id, i.email, i.name, i.role, i.invited_by, u.name AS invited_by_name, i.created_at, i.expires_at,
         i.accepted_at, i.accepted_user_id, i.revoked_at, ${STATUS_SQL} AS status
  FROM invites i JOIN users u ON u.id = i.invited_by`;

const GONE = {
  Accepted: 'This invite has already been used. Sign in instead, or ask your fleet manager for a new invite.',
  Revoked:  'This invite was cancelled. Ask your fleet manager for a new one.',
  Expired:  'This invite has expired. Ask your fleet manager for a new one.',
};
const INVALID = 'This invite link is not valid. Check that you copied all of it, or ask your fleet manager for a new one.';

async function findInvite(db, id) {
  const [[row]] = await db.execute(`${INVITE_SQL} WHERE i.id = ?`, [id]);
  return row || null;
}

async function findInviteByToken(db, token, { forUpdate = false } = {}) {
  const [[row]] = await db.execute(`${INVITE_SQL} WHERE i.token_hash = ?${forUpdate ? ' FOR UPDATE' : ''}`, [hashToken(token)]);
  return row || null;
}

const ROLE_LABELS = {
  FleetManager: 'Fleet Manager', Driver: 'Driver', SafetyOfficer: 'Safety Officer', FinancialAnalyst: 'Financial Analyst',
};

module.exports = { INVITE_DAYS, newToken, hashToken, INVITE_SQL, GONE, INVALID, findInvite, findInviteByToken, ROLE_LABELS };
