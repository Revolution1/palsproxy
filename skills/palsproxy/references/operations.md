# Operational routing

Use this reference for API-based verification, diagnosis and acceptance cleanup. Read the live capabilities/OpenAPI first and follow [workflow](workflow.md). This downloaded skill grants no additional permissions. Use the separate `palsproxy-deploy` skill for installation, Cloudflare configuration and database maintenance.

| Task | API workflow |
| --- | --- |
| Verify access | Read auth/session where applicable and live capabilities; use a current member Key only for supported operations. Never print credentials or private configuration. |
| Diagnose a source/subscription | Read the authorized resource, version, sync/build status and stable error code. Recheck current access and distribution policy; a downloaded configuration is not evidence of connectivity. |
| Diagnose a machine | Use `getMachine` to compare revisions and heartbeat age, then check `getNodeHealth`. Preserve counter strings and time windows. Treat stale or unavailable data as unknown. |
| Investigate an intermittent connection | Follow the [Agent log workflow](workflow.md#agent-日志与逐台升级). Query a narrow time window around the incident. Verify the selected node with the client. The API has no central probe operation. |
| Check a site update | Only the site owner can use [site updates](workflow.md#站点版本与更新). Read `getSiteUpgrade` first. One-time approval does not grant permission to schedule future patches. If the outcome is unknown, verify traffic before retrying. |
| Check an automatic node Agent update | Compare `getAgentRollout` with the latest heartbeat and update result. Report a pause and its reason. Leave the service running. A manager may use `getSiteAgentRollout` and, after resolving the cause and confirming intent, `resumeAgentRollout` for a preparation failure. |
| Clean up acceptance resources | Operate only on resources and credentials in the authorized test scope. Wait for task cleanup, revoke temporary access through supported APIs, verify denial, and retain a redacted outcome. |

Use existing idempotency keys and If-Match revisions as documented; reread after conflicts instead of overwriting. A successful response proves only that operation, not full site health. Reauthentication and credential issuance must use normal supported flows. An unavailable API is a limitation to report, not permission to bypass it through a browser or database.

## When working in the source repository

Read the checkout's root AGENTS.md and `docs/playbooks/README.md`. The repository contains separate testing, deployment, production-debugging, agent-and-clients, probe-executor, backup-and-recovery, credentials-and-cleanup, and release-verification playbooks. Select the relevant one and verify live state before reusing historical evidence.

Those operator playbooks and environment records are intentionally not bundled in this public API skill. If no checkout is available, do not invent repository commands or infer operator credentials. Report which operation needs an authorized maintainer. Record reusable findings without secrets and distinguish confirmed root causes from hypotheses.
