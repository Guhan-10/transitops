-- Stage 4 — user management, audit log, requests and approvals.

-- 4.1 A deactivated user keeps their row (the audit log and requests point at them)
-- but can't sign in, and any token they already hold is refused on the next request.
ALTER TABLE users
  ADD COLUMN active         TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN deactivated_at DATETIME   NULL,
  ADD COLUMN invited_by     INT        NULL;

-- 4.1 Invites. Only a SHA-256 of the token is stored; the link itself is shown once.
CREATE TABLE invites (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  email            VARCHAR(255) NOT NULL,
  name             VARCHAR(120) NOT NULL,
  role             ENUM('FleetManager','Driver','SafetyOfficer','FinancialAnalyst') NOT NULL,
  token_hash       CHAR(64)     NOT NULL UNIQUE,
  invited_by       INT          NOT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at       DATETIME     NOT NULL,
  accepted_at      DATETIME     NULL,
  accepted_user_id INT          NULL,
  revoked_at       DATETIME     NULL,
  INDEX idx_invites_email (email),
  CONSTRAINT fk_invite_by FOREIGN KEY (invited_by) REFERENCES users(id)
);

-- 4.2 Audit log: who did what, when, with the old and new values. Append-only: the app
-- has no route that edits or deletes an entry. Who is copied (name, role) as well as
-- linked, so an entry still reads correctly after the user is renamed or deactivated.
CREATE TABLE audit_log (
  id         BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT          NULL,
  user_name  VARCHAR(120) NULL,
  user_role  VARCHAR(40)  NULL,
  action     VARCHAR(80)  NOT NULL,
  entity     VARCHAR(40)  NOT NULL,
  entity_id  INT          NULL,
  summary    VARCHAR(500) NOT NULL,
  old_value  JSON         NULL,
  new_value  JSON         NULL,
  created_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_audit_entity (entity, entity_id),
  INDEX idx_audit_user (user_id),
  INDEX idx_audit_created (created_at)
);

-- 4.3 Requests: a Safety Officer or Driver asks, the Fleet Manager decides.
CREATE TABLE requests (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  type          ENUM('archive_driver','cancel_trip') NOT NULL,
  target_id     INT          NOT NULL,
  reason        VARCHAR(500) NOT NULL,
  status        ENUM('Pending','Approved','Rejected') NOT NULL DEFAULT 'Pending',
  requested_by  INT          NOT NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_by    INT          NULL,
  decided_at    DATETIME     NULL,
  decision_note VARCHAR(500) NULL,
  INDEX idx_requests_status (status),
  INDEX idx_requests_target (type, target_id),
  CONSTRAINT fk_request_by      FOREIGN KEY (requested_by) REFERENCES users(id),
  CONSTRAINT fk_request_decider FOREIGN KEY (decided_by)   REFERENCES users(id)
);
