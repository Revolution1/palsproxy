import {
  z,
  nodeDNSCheckSchema,
  nodeDNSObservation,
  nodeDNSExpectationSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { NodeDNSRepository } from "../node-dns.ts";
import type { NodeDNSExpectationsRepository } from "../node-dns-expectations.ts";
import { compareDNS } from "../../domain/node-dns-comparison.ts";
import { AppError } from "../../services/errors.ts";
import { PgNodeConfigs } from "./node-configs.ts";
const stateSchema = z.object({
  revision: z.number(),
  bound_revision: z.number().nullable(),
  node_revision: z.number(),
  ipv4: z.array(z.string()),
  ipv6: z.array(z.string()),
  observation: nodeDNSCheckSchema.nullable(),
});
export class PgNodeDNS {
  readonly env: Bindings;
  readonly cleanup: PgNodeConfigs;
  receipt: NodeDNSExpectationsRepository["receipt"];
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.cleanup = new PgNodeConfigs(env, p);
  }
  private async call<T>(
    action:
      | "node_dns_state"
      | "node_dns_observation_save"
      | "node_dns_expectation_save"
      | "node_dns_receipt",
    p: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = {
      ...input,
      principal: p,
      receipt: this.receipt,
      audit_id: crypto.randomUUID(),
    };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        p.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT node_dns_state_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), p.request_id ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
        ]),
      })
      .safeParse(raw);
    if (error.success) {
      const code = error.data.error;
      throw new AppError(
        code,
        code === "forbidden"
          ? 403
          : code === "not_found"
            ? 404
            : code === "invalid_input"
              ? 400
              : 409,
        "节点状态或权限已改变。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "节点 DNS 响应无效。",
      );
    return parsed.data.data;
  }
  observation: NodeDNSRepository["read"] = async (
    p,
    machine_id,
    node_id,
    now = Date.now(),
  ) => {
    const row = await this.call(
      "node_dns_state",
      p,
      { machine_id, node_id },
      stateSchema,
    );
    return nodeDNSObservation(
      machine_id,
      node_id,
      row.node_revision,
      row.observation,
      now,
    );
  };
  saveObservation: NodeDNSRepository["save"] = async (p, input, started_at) => {
    const observation = nodeDNSCheckSchema.parse(input);
    await this.call(
      "node_dns_observation_save",
      p,
      {
        machine_id: observation.machine_id,
        node_id: observation.node_id,
        observation,
        started_at,
      },
      z.null(),
    );
  };
  read: NodeDNSExpectationsRepository["read"] = async (
    p,
    machine_id,
    node_id,
  ) => {
    const { observation, ...row } = await this.call(
      "node_dns_state",
      p,
      { machine_id, node_id },
      stateSchema,
    );
    const observed = nodeDNSObservation(
      machine_id,
      node_id,
      row.node_revision,
      observation,
    );
    return nodeDNSExpectationSchema.parse({
      machine_id,
      node_id,
      ...row,
      comparison: compareDNS(row, observed),
      valid_until: observed.valid_until,
    });
  };
  save: NodeDNSExpectationsRepository["save"] = async (
    p,
    machine_id,
    node_id,
    revision,
    input,
  ) => {
    await this.call(
      "node_dns_expectation_save",
      p,
      { machine_id, node_id, revision, input },
      z.null(),
    );
  };
  readReceipt: NodeDNSExpectationsRepository["readReceipt"] = async (p, id) =>
    this.call(
      "node_dns_receipt",
      p,
      { id },
      z
        .object({
          id: z.string(),
          request_hash: z.string(),
          resource_kind: z.literal("node"),
          resource_id: z.string(),
          response_json: z.string().nullable(),
          response_sealed: z.string().nullable(),
          created_at: z.number(),
          expires_at: z.number(),
          available: z.number(),
        })
        .nullable(),
    );
  cleanReceipts: NodeDNSExpectationsRepository["cleanReceipts"] = async (now) =>
    this.cleanup.cleanReceipts(now);
}
