import type { DurableObjectState } from "@cloudflare/workers-types";
import type { egressLogSchema, z } from "@palsproxy/contracts";
import {
  deliverEgressAudit,
  type EgressAudit,
} from "../repositories/egress-audit.ts";
import type { Bindings } from "../types.ts";

const week = 7 * 86400;
type Entry = z.infer<typeof egressLogSchema>["items"][number];
export class EgressHistory {
  private readonly state: DurableObjectState;
  private readonly env: Bindings;
  constructor(state: DurableObjectState, env: Bindings) {
    this.state = state;
    this.env = env;
    const sql = state.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS pending_audit(id TEXT PRIMARY KEY,event TEXT NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS runtime_log(seq INTEGER PRIMARY KEY AUTOINCREMENT,peer TEXT NOT NULL,at INTEGER NOT NULL,event TEXT NOT NULL,previous TEXT,elapsed_ms INTEGER,error TEXT)",
    );
    sql.exec("CREATE INDEX IF NOT EXISTS log_peer ON runtime_log(peer,seq)");
    sql.exec("CREATE INDEX IF NOT EXISTS log_time ON runtime_log(at)");
  }
  record(
    id: string,
    event: Entry["event"],
    data: Partial<Pick<Entry, "previous" | "elapsed_ms" | "error">> = {},
  ) {
    this.state.storage.sql.exec(
      "INSERT INTO runtime_log(peer,at,event,previous,elapsed_ms,error) VALUES(?,?,?,?,?,?)",
      id,
      Math.floor(Date.now() / 1000),
      event,
      data.previous ?? null,
      data.elapsed_ms ?? null,
      data.error ?? null,
    );
    this.state.waitUntil(this.armCleanup());
  }
  list(id: string, cursor?: string) {
    const rows = this.state.storage.sql
      .exec<Entry>(
        "SELECT seq,at,event,previous,elapsed_ms,error FROM runtime_log WHERE peer=? AND seq<? AND at>? ORDER BY seq DESC LIMIT 51",
        id,
        cursor ? Number(cursor) : Number.MAX_SAFE_INTEGER,
        Math.floor(Date.now() / 1000) - week,
      )
      .toArray();
    return {
      items: rows.slice(0, 50),
      next_cursor: rows.length > 50 ? String(rows[49].seq) : null,
    };
  }
  // Called inside the same synchronous transaction as the registry write.
  enqueue(event: EgressAudit) {
    this.state.storage.sql.exec(
      "INSERT INTO pending_audit VALUES(?,?)",
      event.id,
      JSON.stringify(event),
    );
  }
  async deliver(event: EgressAudit) {
    await deliverEgressAudit(this.env, event);
    this.state.storage.sql.exec(
      "DELETE FROM pending_audit WHERE id=?",
      event.id,
    );
  }
  private async armCleanup() {
    const storage = this.state.storage;
    if ((await storage.getAlarm()) === null)
      await storage.setAlarm(Date.now() + week * 1000);
  }
  async alarm() {
    const storage = this.state.storage;
    const sql = storage.sql;
    const now = Math.floor(Date.now() / 1000);
    sql.exec(
      "DELETE FROM runtime_log WHERE seq IN (SELECT seq FROM runtime_log WHERE at<=? ORDER BY at LIMIT 500)",
      now - week,
    );
    const pending = sql
      .exec<{ event: string }>(
        "SELECT event FROM pending_audit ORDER BY rowid LIMIT 10",
      )
      .toArray();
    if (pending.length) {
      // Schedule recovery before external I/O, including prolonged database outages.
      await storage.setAlarm(Date.now() + 60000);
      for (const row of pending) {
        try {
          await this.deliver(JSON.parse(row.event));
        } catch {
          return;
        }
      }
      return;
    }
    const oldest = sql
      .exec<{ at: number }>("SELECT at FROM runtime_log ORDER BY at LIMIT 1")
      .toArray()[0];
    if (oldest)
      await storage.setAlarm(
        oldest.at + week <= now
          ? Date.now() + 1000
          : Math.max(Date.now() + 3600000, (oldest.at + week) * 1000),
      );
  }
}
