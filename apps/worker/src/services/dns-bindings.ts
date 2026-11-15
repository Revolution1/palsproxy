import { PgDNSBindings } from "../repositories/postgres/dns-bindings.ts";
import {
  dnsBindingDetachSchema,
  nodeDNSBindingSchema,
  z,
} from "@palsproxy/contracts";
import { dnsChangeInputSchema } from "../domain/dns-change-plan.ts";
import { DNSBindingsRepository } from "../repositories/dns-bindings.ts";
import { idempotent } from "./idempotency.ts";
import { AppError } from "./errors.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
export class DNSBindingsService {
  private env: Bindings;
  private p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async detach(
    machine: string,
    node: string,
    revision: number,
    input: unknown,
    key?: string,
  ) {
    const parsed = dnsBindingDetachSchema.safeParse(input);
    if (
      !parsed.success ||
      !z.uuid().safeParse(machine).success ||
      !z.uuid().safeParse(node).success ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      throw new AppError("invalid_input", 400, "解绑输入无效。");
    if (!["session", "key"].includes(this.p.kind))
      throw new AppError("forbidden", 403, "此身份不能解绑。");
    const repo =
      this.env.DATABASE_PROVIDER === "postgres"
        ? new PgDNSBindings(this.env, this.p)
        : new DNSBindingsRepository(this.env.DB);
    return idempotent(
      this.env,
      repo,
      this.p,
      `POST /machines/${machine}/nodes/${node}/dns-binding/detach`,
      key,
      { revision, ...parsed.data },
      async (prepare) => {
        const response = { ok: true as const };
        await prepare(response, "dns_binding", parsed.data.operation_id);
        await repo.detach(
          this.p,
          machine,
          node,
          parsed.data.operation_id,
          revision,
        );
        return response;
      },
    );
  }
  async read(machine: string, node: string) {
    if (
      !z.uuid().safeParse(machine).success ||
      !z.uuid().safeParse(node).success
    )
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
    if (!["session", "key"].includes(this.p.kind))
      throw new AppError("forbidden", 403, "此身份不能读取绑定。");
    const rows = await (
      this.env.DATABASE_PROVIDER === "postgres"
        ? new PgDNSBindings(this.env, this.p)
        : new DNSBindingsRepository(this.env.DB)
    ).binding(this.p, machine, node);
    const project = (row: NonNullable<typeof rows.active>) => ({
      operation_id: row.operation_id,
      node_id: row.node_id,
      node_revision: row.node_revision,
      revision: row.revision,
      host: row.name,
      connection: {
        id: row.connection_id,
        name: row.connection_name,
        status: row.connection_status,
      },
      created_at: row.created_at,
      records: z
        .array(dnsChangeInputSchema.shape.current.element)
        .parse(JSON.parse(String(row.records)))
        .map((record) => ({
          type: record.type,
          address: record.content,
          ttl: record.ttl,
          proxied: record.proxied,
        })),
    });
    return nodeDNSBindingSchema.parse({
      active: rows.active ? project(rows.active) : null,
      latest_detached: rows.latest_detached
        ? {
            ...project(rows.latest_detached),
            detached_at: rows.latest_detached.detached_at,
            reason: rows.latest_detached.reason,
          }
        : null,
    });
  }
}
