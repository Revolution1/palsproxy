import {
  dnsConnectionSchema,
  type z,
  type dnsConnectionCreateSchema,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import type { Receipt } from "../services/idempotency.ts";
import { AppError } from "../services/errors.ts";
const columns =
  "d.id,d.name,d.provider,d.zone_id,d.zone_name,d.names,d.revision,d.status,d.created_at,d.updated_at";
export class DNSConnectionsRepository extends CircleRepository {
  private access(
    p: Principal,
    scope: "dns:read" | "dns:write",
    create = false,
  ) {
    const scopeGuard = p.kind === "key"
      ? `AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='${scope}') AND ${create ? "json_extract(k.resource_policy,'$.dns_connections.allow_create')=1 AND json_array_length(k.resource_policy,'$.dns_connections.existing_ids')<100" : "EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.dns_connections.existing_ids') WHERE value=d.id)"})`
      : "";
    return (create ? "" : "AND d.site_node_id IS NULL ") + scopeGuard;
  }
  private args(p: Principal) {
    return p.kind === "key" ? [p.hash] : [];
  }
  private safe(row: any) {
    return dnsConnectionSchema.parse({
      ...row,
      names: JSON.parse(row.names),
      verification: "not_checked",
    });
  }
  async list(p: Principal, cursor: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT ${columns} FROM dns_connections d WHERE d.owner_id=? AND d.id>? ${this.access(p, "dns:read")} ORDER BY d.id LIMIT 51`,
        p.id,
        cursor,
        ...this.args(p),
      ),
    ]);
    const rows = result.at(-1)!.results;
    return {
      items: rows.slice(0, 50).map((row) => this.safe(row)),
      next_cursor:
        rows.length > 50 ? String((rows[49] as { id: string }).id) : null,
    };
  }
  async read(p: Principal, id: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT ${columns} FROM dns_connections d WHERE d.owner_id=? AND d.id=? ${this.access(p, "dns:read")}`,
        p.id,
        id,
        ...this.args(p),
      ),
    ]);
    const row = result.at(-1)!.results[0];
    if (!row) throw new AppError("not_found", 404, "授权不存在或不可访问。");
    return this.safe(row);
  }
  async readReceipt(p: Principal, id: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT r.*,EXISTS(SELECT 1 FROM dns_connections d WHERE d.id=r.resource_id AND d.owner_id=? AND ((r.resource_kind='dns_connection' AND d.status='active') OR (r.resource_kind='dns_connection_revocation' AND d.status='revoked')) ${this.access(p, "dns:write")}) AS available FROM operation_receipts r WHERE r.id=?`,
        p.id,
        ...this.args(p),
        id,
      ),
    ]);
    return (
      (result.at(-1)!.results[0] as
        (Receipt & { available: number }) | undefined) ?? null
    );
  }
  async create(
    p: Principal,
    id: string,
    input: Omit<z.infer<typeof dnsConnectionCreateSchema>, "token">,
    sealed: string,
    now: number,
  ) {
    await this.write(p, "dns_connection.created", id, [
      this.statement(
        `INSERT INTO dns_connections(id,owner_id,name,provider,zone_id,zone_name,names,revision,status,token_sealed,created_at,updated_at) SELECT ?,?,?,?,?,?,?,1,'active',?,?,? WHERE (SELECT COUNT(*) FROM dns_connections WHERE owner_id=? AND status='active' AND site_node_id IS NULL)<20 ${this.access(p, "dns:write", true)}`,
        id,
        p.id,
        input.name,
        input.provider,
        input.zone_id,
        input.zone_name,
        JSON.stringify(input.names),
        sealed,
        now,
        now,
        p.id,
        ...this.args(p),
      ),
      ...this.guard(),
      ...(p.kind === "key"
        ? [
            this.statement(
              "UPDATE api_keys SET resource_policy=json_insert(resource_policy,'$.dns_connections.existing_ids[#]',?) WHERE token_hash=?",
              id,
              p.hash,
            ),
            ...this.guard(),
          ]
        : []),
    ]);
  }
  async replace(
    p: Principal,
    id: string,
    revision: number,
    sealed: string | null,
    now: number,
  ) {
    await this.write(
      p,
      sealed === null ? "dns_connection.revoked" : "dns_connection.rotated",
      id,
      [
        this.statement(
          `UPDATE dns_connections AS d SET revision=revision+1,token_sealed=?,status=?,updated_at=? WHERE d.id=? AND d.owner_id=? AND d.revision=? AND d.revision<9007199254740991 AND d.status='active' ${this.access(p, "dns:write")}`,
          sealed,
          sealed === null ? "revoked" : "active",
          now,
          id,
          p.id,
          revision,
          ...this.args(p),
        ),
        ...this.guard(),
      ],
    );
  }
  // Internal use only: callers must also authorize the target machine and binding.
  async credential(p: Principal, id: string, revision: number) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT ${columns},d.owner_id,d.token_sealed FROM dns_connections d WHERE d.owner_id=? AND d.id=? AND d.revision=? AND d.status='active' ${this.access(p, "dns:write")}`,
        p.id,
        id,
        revision,
        ...this.args(p),
      ),
    ]);
    const row = result.at(-1)!.results[0];
    if (!row)
      throw new AppError("revision_conflict", 409, "授权已变化或不可使用。");
    return row as unknown as {
      id: string;
      owner_id: string;
      revision: number;
      token_sealed: string;
      zone_id: string;
      zone_name: string;
      names: string;
    };
  }
}
