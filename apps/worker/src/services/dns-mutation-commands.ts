import {
  dnsMutationPreviewSchema,
  dnsMutationConfirmSchema,
  z,
} from "@palsproxy/contracts";
import { DNSMutationPreviewsService } from "./dns-mutation-previews.ts";
import { DNSMutationOperationsService } from "./dns-mutation-operations.ts";
import { projectDNSOperation } from "./dns-operation-view.ts";
import { idempotent } from "./idempotency.ts";
import { AppError } from "./errors.ts";
import { DNSProviderError } from "../adapters/cloudflare-dns.ts";
import type { Principal } from "./principal.ts";
import type { Bindings } from "../types.ts";
// Public boundary: provider snapshots are projected here, never serialized directly.
function project(
  raw: Awaited<ReturnType<DNSMutationPreviewsService["preview"]>> & {
    consumed?: boolean;
  },
) {
  const address = (r: {
    name: string;
    type: string;
    content: string;
    ttl: number;
    proxied: boolean;
  }) => ({
    name: r.name,
    type: r.type,
    content: r.content,
    ttl: r.ttl,
    proxied: r.proxied,
  });
  const conflicts = Array.isArray(raw.conflicts)
    ? raw.conflicts.map((c) => ({ reason: c.reason, name: raw.host }))
    : "reason" in raw.conflicts
      ? [{ reason: "unsupported_zone", name: raw.host }]
      : raw.conflicts.conflicts.map((c) => ({
          reason: "delegation",
          name: c.name,
        }));
  return dnsMutationPreviewSchema.parse({
    id: raw.id,
    machine_id: raw.machine_id,
    node_id: raw.node_id,
    node_revision: raw.node_revision,
    connection_id: raw.connection_id,
    connection_revision: raw.connection_revision,
    binding_operation_id: raw.binding_operation_id,
    binding_revision: raw.binding_revision,
    action: raw.action,
    host: raw.host,
    state: raw.state,
    checked_at: raw.checked_at,
    expires_at: raw.expires_at,
    consumed: raw.consumed ?? false,
    conflicts,
    changes: raw.changes.map((c) => ({
      action: c.action,
      ...("before" in c ? { before: address(c.before) } : {}),
      ...("after" in c ? { after: address(c.after) } : {}),
    })),
  });
}
export class DNSMutationCommandsService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  private ids(machine: string, node: string) {
    if (
      !z.uuid().safeParse(machine).success ||
      !z.uuid().safeParse(node).success
    )
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
  }
  async preview(machine: string, node: string, raw: unknown) {
    this.ids(machine, node);
    return project(
      await new DNSMutationPreviewsService(this.env, this.p).preview(
        machine,
        node,
        raw,
      ),
    );
  }
  async read(machine: string, node: string) {
    this.ids(machine, node);
    return project(
      await new DNSMutationPreviewsService(this.env, this.p).repo.readMutation(
        this.p,
        machine,
        node,
      ),
    );
  }
  async confirm(machine: string, node: string, raw: unknown, key?: string) {
    this.ids(machine, node);
    const parsed = dnsMutationConfirmSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "invalid_input",
        400,
        "变更确认无效，删除需要明确确认。",
      );
    const executor = new DNSMutationOperationsService(this.env, this.p),
      repo = executor.repo;
    const result = await idempotent(
      this.env,
      repo,
      this.p,
      `POST /machines/${machine}/nodes/${node}/dns-mutation`,
      key,
      parsed.data,
      async (prepare) => {
        const id = crypto.randomUUID(),
          response = { id };
        await prepare(response, "dns_operation", id);
        await repo.prepareMutation(
          this.p,
          machine,
          node,
          parsed.data.preview_id,
          id,
          parsed.data.action,
        );
        return response;
      },
    );
    const op = await repo.operation(this.p, result.id);
    if (
      op.machine_id !== machine ||
      op.node_id !== node ||
      op.kind !== parsed.data.action
    )
      throw new AppError("revision_conflict", 409, "操作与原请求不一致。");
    try {
      return projectDNSOperation(await executor.execute(op.id));
    } catch (error) {
      if (error instanceof DNSProviderError)
        throw new AppError(
          error.code === "rate_limited"
            ? "rate_limited"
            : "upstream_unavailable",
          error.code === "rate_limited" ? 429 : 503,
          "DNS 检查暂不可用，请读取操作状态。",
          true,
        );
      throw error;
    }
  }
}
