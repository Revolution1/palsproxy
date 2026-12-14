import type { Database } from "../database/port.ts";

import type { SetupInput } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
export type InstanceRow = {
  site_name: string;
  description: string; help_url: string; default_language: "zh-CN" | "en"; timezone: string;
  setup_key: string;
  setup_request_hash: string;
};
export class InstanceRepository {
  private db?: Database;
  private requestId?: string;
  constructor(db?: Database, requestId?: string) {
    this.requestId = requestId;
    this.db = db;
  }
  private database() {
    if (!this.db)
      throw new AppError("storage_unavailable", 503, "实例存储尚未配置。");
    return this.db;
  }
  async read() {
    const db = this.database();
    try {
      const schema = await db
        .prepare("SELECT version FROM schema_meta WHERE version = 1")
        .first();
      if (!schema) throw new Error("schema missing");
      return await db
        .prepare(
          "SELECT site_name, setup_key, setup_request_hash, description, help_url, default_language, timezone FROM instance_state WHERE id = 1",
        )
        .first<InstanceRow>();
    } catch {
      throw new AppError(
        "storage_unavailable",
        503,
        "实例存储尚未准备好，请检查绑定与迁移。",
      );
    }
  }
  async initialize(input: SetupInput, key: string, hash: string) {
    const db = this.database(),
      now = new Date().toISOString(),
      memberId = crypto.randomUUID();
    // The first INSERT serializes setup; any failure rolls back owner and audit too.
    await db.batch([
      db
        .prepare(
          "INSERT INTO instance_state(id, site_name, setup_key, setup_request_hash, initialized_at) VALUES(1, ?, ?, ?, ?)",
        )
        .bind(input.siteName, key, hash, now),
      db
        .prepare(
          "INSERT INTO members(id, normalized_email, display_name, role, status, created_at) VALUES(?, ?, ?, 'owner', 'pending_verification', ?)",
        )
        .bind(memberId, input.ownerEmail, input.ownerName, now),
      db
        .prepare(
          "INSERT INTO audit_events(id, actor_id, action, resource_id, created_at, request_id) VALUES(?, ?, 'instance.initialize', 'instance', ?, ?)",
        )
        .bind(crypto.randomUUID(), memberId, now, this.requestId ?? null),
    ]);
  }
}
