-- Deployment-operator recovery only. Run both statements in ONE atomic D1 batch.
-- Preflight, backup, deployment readiness and target confirmation: docs/access-recovery.md.
-- Existing sessions/OAuth flows intentionally remain invalid. No credential is restored.
UPDATE access_policy SET password_allowed=1,github_allowed=1,revision=revision+1 WHERE id=1;
UPDATE auth_policy SET password_enabled=environment_password,github_enabled=environment_github,password_epoch=password_epoch+1,github_epoch=github_epoch+1 WHERE id=1;
