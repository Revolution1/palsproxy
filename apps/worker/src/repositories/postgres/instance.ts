import type { SetupInput } from "@palsproxy/contracts";
import type { PostgresDatabase } from "../../database/postgres.ts";
import type { InstanceStore } from "../identity.ts";
type Row = NonNullable<Awaited<ReturnType<InstanceStore["read"]>>>;
export class PostgresInstanceRepository implements InstanceStore {
  readonly db: PostgresDatabase;
  readonly requestId?: string;
  constructor(db: PostgresDatabase, requestId?: string) {
    this.db = db;
    this.requestId = requestId;
  }
  read() {
    return this.db.read(async (tx) => {
      if (!(await tx.first("SELECT version FROM schema_meta WHERE version=1")))
        throw Error("Schema missing");
      return tx.first<Row>(
        "SELECT site_name,setup_key,setup_request_hash,description,help_url,default_language,timezone FROM instance_state WHERE id=1",
      );
    });
  }
  async initialize(input: SetupInput, key: string, hash: string) {
    const now = new Date().toISOString(),
      id = crypto.randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.query(
        "INSERT INTO instance_state(id,site_name,setup_key,setup_request_hash,initialized_at) VALUES(1,$1,$2,$3,$4)",
        [input.siteName, key, hash, now],
      );
      await tx.query(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES($1,$2,$3,'owner','pending_verification',$4)",
        [id, input.ownerEmail, input.ownerName, now],
      );
      await tx.query(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES($1,$2,'instance.initialize','instance',$3,$4)",
        [crypto.randomUUID(), id, now, this.requestId ?? null],
      );
    });
  }
}
