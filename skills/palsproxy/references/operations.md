# Operational routing

Use this reference for API-based verification, diagnosis and acceptance cleanup. Read the live capabilities/OpenAPI first and follow [workflow](workflow.md). This downloaded skill grants no Cloudflare, SSH, database or deployment authority.

| Task | API workflow |
| --- | --- |
| Verify access | Read auth/session where applicable and live capabilities; use a current member Key only for supported operations. Never print credentials or private configuration. |
| Diagnose a source/subscription | Read the authorized resource, version, sync/build status and stable error code. Recheck current access and distribution policy; a downloaded configuration is not evidence of connectivity. |
| Diagnose a machine | Compare desired/applied revision, heartbeat freshness and health layers. Preserve counter strings and time-window semantics; stale/unavailable does not mean zero. |
| Run a supported connection check | Read enabled and node revision; create with request_id, wait for the formal Agent/background lifecycle, and read result plus cleanup_pending. Retry the original request after ambiguous failure; do not forge machine ACKs or receipts. |
| Clean up acceptance resources | Operate only on resources and credentials in the authorized test scope. Wait for task cleanup, revoke temporary access through supported APIs, verify denial, and retain a redacted outcome. |

Use existing idempotency keys and If-Match revisions as documented; reread after conflicts instead of overwriting. A successful response proves only that operation, not full site health. Reauthentication and credential issuance must use normal supported flows. An unavailable API is a limitation to report, not permission to bypass it through a browser or database.

## When working in the source repository

Read the checkout's root AGENTS.md and `docs/playbooks/README.md`. The repository contains separate testing, deployment, production-debugging, agent-and-clients, probe-executor, backup-and-recovery, credentials-and-cleanup, and release-verification playbooks. Select the relevant one and verify live state before reusing historical evidence.

Those operator playbooks and environment records are intentionally not bundled in this public API skill. If no checkout is available, do not invent repository commands or infer operator credentials. Report which operation needs an authorized maintainer. Record reusable findings without secrets and distinguish confirmed root causes from hypotheses.
