import { readFile } from "node:fs/promises";
// Explicit boundaries keep trigger bodies intact. Legacy migrations contain
// only simple statements; new migrations with internal semicolons use markers.
export function migrationStatements(sql: string): string[] {
  return sql
    .split(
      sql.includes("--> statement-breakpoint")
        ? "--> statement-breakpoint"
        : ";",
    )
    .map((statement) => statement.trim())
    .filter(Boolean);
}

// Table-rebuild upgrade tests must start from the actual historical column set.
export async function beforeSourceLifecycle(db: {
  prepare: (sql: string) => {
    run: () => Promise<unknown>;
    all: () => Promise<{ results: { name: string; sql: string }[] }>;
  };
}) {
  const triggers = (
    await db
      .prepare(
        "SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name IN ('source_governance_quarantine_lock','source_governance_review_lock','source_governance_review_complete')",
      )
      .all()
  ).results;
  for (const trigger of triggers)
    await db.prepare("DROP TRIGGER " + trigger.name).run();
  for (const sql of [
    "ALTER TABLE sources DROP COLUMN purposes",
    "DROP INDEX sources_live_owner",
    "ALTER TABLE sources DROP COLUMN refresh_paused",
    "ALTER TABLE sources DROP COLUMN distribution_paused",
    "ALTER TABLE sources DROP COLUMN deleted_at",
  ])
    await db.prepare(sql).run();
  return async () => {
    for (const trigger of triggers) await db.prepare(trigger.sql).run();
  };
}

// The old target migrations replace subscriptions. Remove newer columns and
// dependent triggers first, then restore them from the actual migration.
export async function beforeSubscriptionTargets(db: {
  prepare: (sql: string) => { run: () => Promise<unknown> };
}) {
  for (const sql of [
    "DROP TRIGGER subscription_charge_insert",
    "DROP TRIGGER subscription_charge_update",
    "DROP TRIGGER quota_window",
    "DROP TRIGGER quota_roster",
    "DROP INDEX subscription_due",
    "ALTER TABLE subscriptions DROP COLUMN quota_blocked",
    "ALTER TABLE subscriptions DROP COLUMN quota_meter",
    "ALTER TABLE subscriptions DROP COLUMN quota_policy",
    "ALTER TABLE subscriptions DROP COLUMN routing",
  ])
    await db.prepare(sql).run();
  return async () => {
    for (const file of ["0142_smart_routing", "0148_subscription_quota"]) {
      const sql = await readFile(
        new URL(
          "../../../../packages/database/migrations/" + file + ".sql",
          import.meta.url,
        ),
        "utf8",
      );
      for (const statement of migrationStatements(sql))
        if (
          /ALTER TABLE subscriptions|CREATE INDEX subscription_due|CREATE TRIGGER (quota_|subscription_charge_)/.test(
            statement,
          )
        )
          await db.prepare(statement).run();
    }
  };
}
