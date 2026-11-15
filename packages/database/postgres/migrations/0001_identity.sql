-- Native PostgreSQL identity baseline. Executed within the selected schema's transaction.
-- Application tables explicitly use standard PostgreSQL heap, including on OrioleDB projects.
SET LOCAL default_table_access_method='heap';
CREATE TABLE schema_meta(version INTEGER PRIMARY KEY CHECK(version=1));
INSERT INTO schema_meta VALUES(1);
CREATE TABLE members (
 id TEXT PRIMARY KEY,normalized_email TEXT NOT NULL UNIQUE,display_name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN('owner','admin','member')),
 status TEXT NOT NULL CHECK(status IN('pending_verification','active','suspended')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),created_at TEXT NOT NULL,
 email_verified INTEGER NOT NULL DEFAULT 0 CHECK(email_verified IN(0,1)),
 bio TEXT NOT NULL DEFAULT '',avatar_hash TEXT
);
CREATE UNIQUE INDEX single_owner ON members(role) WHERE role='owner';
CREATE TABLE instance_state(
 id INTEGER PRIMARY KEY CHECK(id=1),site_name TEXT NOT NULL,setup_key TEXT NOT NULL UNIQUE,
 setup_request_hash TEXT NOT NULL,initialized_at TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,
 description TEXT NOT NULL DEFAULT '',help_url TEXT NOT NULL DEFAULT '',
 default_language TEXT NOT NULL DEFAULT 'zh-CN' CHECK(default_language IN('zh-CN','en')),
 timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai'
);
CREATE TABLE audit_events(
 id TEXT PRIMARY KEY,actor_id TEXT NOT NULL REFERENCES members(id),action TEXT NOT NULL,
 resource_id TEXT NOT NULL,created_at TEXT NOT NULL,request_id TEXT
);
CREATE TABLE access_policy(
 id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL DEFAULT 1,
 invitations_enabled INTEGER NOT NULL DEFAULT 1 CHECK(invitations_enabled IN(0,1)),
 invitation_days INTEGER NOT NULL DEFAULT 3 CHECK(invitation_days BETWEEN 1 AND 30),
 member_limit INTEGER NOT NULL DEFAULT 1000 CHECK(member_limit>=1),
 session_days INTEGER NOT NULL DEFAULT 7 CHECK(session_days BETWEEN 1 AND 90),
 key_days INTEGER NOT NULL DEFAULT 90 CHECK(key_days BETWEEN 1 AND 365),
 member_invitations INTEGER NOT NULL DEFAULT 0 CHECK(member_invitations IN(0,1)),
 password_allowed INTEGER NOT NULL DEFAULT 1 CHECK(password_allowed IN(0,1)),
 github_allowed INTEGER NOT NULL DEFAULT 1 CHECK(github_allowed IN(0,1))
);
INSERT INTO access_policy(id) VALUES(1);
CREATE TABLE auth_policy(
 id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL CHECK(revision>0),
 password_enabled INTEGER NOT NULL CHECK(password_enabled IN(0,1)),github_enabled INTEGER NOT NULL CHECK(github_enabled IN(0,1)),
 password_epoch INTEGER NOT NULL DEFAULT 1,github_epoch INTEGER NOT NULL DEFAULT 1,
 environment_password INTEGER NOT NULL DEFAULT 0,environment_github INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE password_credentials(
 member_id TEXT PRIMARY KEY REFERENCES members(id),password_hash TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1,changed_at BIGINT NOT NULL
);
CREATE TABLE member_identities(
 provider TEXT NOT NULL CHECK(provider='github'),provider_user_id TEXT NOT NULL,
 member_id TEXT NOT NULL UNIQUE REFERENCES members(id),PRIMARY KEY(provider,provider_user_id)
);
CREATE TABLE sessions(
 token_hash TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id),
 method TEXT NOT NULL CHECK(method IN('password','github')),policy_epoch INTEGER NOT NULL,
 credential_version INTEGER NOT NULL,created_at BIGINT NOT NULL,expires_at BIGINT NOT NULL,revoked_at BIGINT
);
CREATE INDEX sessions_member ON sessions(member_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE auth_rate_limits(key_hash TEXT PRIMARY KEY,window_start BIGINT NOT NULL,attempts INTEGER NOT NULL);
CREATE INDEX auth_rate_limits_window ON auth_rate_limits(window_start);
CREATE TABLE invitations(
 id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,email TEXT,created_by TEXT NOT NULL REFERENCES members(id),
 created_at BIGINT NOT NULL,expires_at BIGINT NOT NULL,consumed_at BIGINT,revoked_at BIGINT
);
CREATE TABLE oauth_transactions(
 state_hash TEXT PRIMARY KEY,verifier_hash TEXT NOT NULL,invitation_hash TEXT,
 bootstrap_member_id TEXT REFERENCES members(id),policy_epoch INTEGER NOT NULL,expires_at BIGINT NOT NULL
);
CREATE INDEX oauth_transactions_expiry ON oauth_transactions(expires_at);
-- No PostgREST grants: backend credentials only. Other schemas remain untouched.

