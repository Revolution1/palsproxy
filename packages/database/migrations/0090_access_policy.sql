CREATE TABLE access_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 1,
 invitations_enabled INTEGER NOT NULL DEFAULT 1 CHECK(invitations_enabled IN(0,1)),
 invitation_days INTEGER NOT NULL DEFAULT 3 CHECK(invitation_days BETWEEN 1 AND 30),
 member_limit INTEGER NOT NULL DEFAULT 1000 CHECK(member_limit>=1),
 session_days INTEGER NOT NULL DEFAULT 7 CHECK(session_days BETWEEN 1 AND 90),
 key_days INTEGER NOT NULL DEFAULT 90 CHECK(key_days BETWEEN 1 AND 365),
 member_invitations INTEGER NOT NULL DEFAULT 0 CHECK(member_invitations IN(0,1)),
 password_allowed INTEGER NOT NULL DEFAULT 1 CHECK(password_allowed IN(0,1)),
 github_allowed INTEGER NOT NULL DEFAULT 1 CHECK(github_allowed IN(0,1))
);
INSERT INTO access_policy(id,member_limit) SELECT 1,MAX(1000,COUNT(*)) FROM members;
ALTER TABLE auth_policy ADD COLUMN environment_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE auth_policy ADD COLUMN environment_github INTEGER NOT NULL DEFAULT 1;
UPDATE auth_policy SET environment_password=password_enabled,environment_github=github_enabled;
