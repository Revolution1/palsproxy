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
  prepare: (sql: string) => { run: () => Promise<unknown>; all: () => Promise<{results: {name:string;sql:string}[]}> };
}) {
  const triggers=(await db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name IN ('source_governance_quarantine_lock','source_governance_review_lock','source_governance_review_complete')").all()).results;
  for(const trigger of triggers)await db.prepare('DROP TRIGGER '+trigger.name).run();
  for (const sql of [
    "ALTER TABLE sources DROP COLUMN purposes",
    "DROP INDEX sources_live_owner",
    "ALTER TABLE sources DROP COLUMN refresh_paused",
    "ALTER TABLE sources DROP COLUMN distribution_paused",
    "ALTER TABLE sources DROP COLUMN deleted_at",
  ])
    await db.prepare(sql).run();
  return async()=>{for(const trigger of triggers)await db.prepare(trigger.sql).run();};
}
