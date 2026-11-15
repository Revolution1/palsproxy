ALTER TABLE members ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0 CHECK(email_verified IN (0,1));
CREATE TABLE auth_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>0),
 password_enabled INTEGER NOT NULL, github_enabled INTEGER NOT NULL,
 password_epoch INTEGER NOT NULL DEFAULT 1, github_epoch INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE password_credentials (
 member_id TEXT PRIMARY KEY REFERENCES members(id), password_hash TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1, changed_at INTEGER NOT NULL
);
CREATE TABLE member_identities (
 provider TEXT NOT NULL CHECK(provider='github'), provider_user_id TEXT NOT NULL,
 member_id TEXT NOT NULL UNIQUE REFERENCES members(id), PRIMARY KEY(provider,provider_user_id)
);
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id),
 method TEXT NOT NULL CHECK(method IN ('password','github')), policy_epoch INTEGER NOT NULL,
 credential_version INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 revoked_at INTEGER
);
CREATE INDEX sessions_member ON sessions(member_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE auth_rate_limits (key_hash TEXT PRIMARY KEY, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL);
CREATE TABLE invitations (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, email TEXT,
 created_by TEXT NOT NULL REFERENCES members(id), created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL, consumed_at INTEGER, revoked_at INTEGER
);
CREATE TABLE oauth_transactions (
 state_hash TEXT PRIMARY KEY, verifier_hash TEXT NOT NULL, invitation_hash TEXT,
 bootstrap_member_id TEXT REFERENCES members(id), policy_epoch INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
-- D1 batch aborts on failed CHECK: enforce one-row conditional transitions atomically.
CREATE TABLE auth_transaction_guards (id TEXT PRIMARY KEY, ok INTEGER NOT NULL CHECK(ok=1));

CREATE INDEX auth_rate_limits_window ON auth_rate_limits(window_start);
CREATE INDEX oauth_transactions_expiry ON oauth_transactions(expires_at);
