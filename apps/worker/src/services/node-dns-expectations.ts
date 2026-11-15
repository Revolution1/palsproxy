import {PgNodeDNS} from "../repositories/postgres/node-dns.ts";
import { nodeDNSExpectationInputSchema, z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { NodeDNSExpectationsRepository } from "../repositories/node-dns-expectations.ts";
import { canonicalAddresses } from "../domain/node-dns-comparison.ts";
import { idempotent } from "./idempotency.ts";
import { AppError } from "./errors.ts";
export class NodeDNSExpectationsService {
  readonly repo: Pick<NodeDNSExpectationsRepository,"read"|"save"|"receipt"|"readReceipt"|"cleanReceipts">;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.repo = env.DATABASE_PROVIDER==="postgres"?new PgNodeDNS(env,p):new NodeDNSExpectationsRepository(env.DB);
    this.env = env;
    this.p = p;
  }
  private ids(machineId: string, nodeId: string) {
    if (
      !z.uuid().safeParse(machineId).success ||
      !z.uuid().safeParse(nodeId).success
    )
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
  }
  read(machineId: string, nodeId: string) {
    this.ids(machineId, nodeId);
    return this.repo.read(this.p, machineId, nodeId);
  }
  async save(
    machineId: string,
    nodeId: string,
    revision: number,
    input: unknown,
    key?: string,
  ) {
    this.ids(machineId, nodeId);
    const parsed = nodeDNSExpectationInputSchema.safeParse(input);
    if (!parsed.success || !Number.isSafeInteger(revision) || revision < 1)
      throw new AppError("invalid_input", 400, "预期地址无效。");
    const data = {
      ...parsed.data,
      ipv4: canonicalAddresses(parsed.data.ipv4),
      ipv6: canonicalAddresses(parsed.data.ipv6),
    };
    return idempotent(
      this.env,
      this.repo,
      this.p,
      `PUT /machines/${machineId}/nodes/${nodeId}/dns-expectation`,
      key,
      { revision, ...data },
      async (prepare) => {
        const response = { ok: true as const };
        await prepare(response, "node", nodeId);
        await this.repo.save(this.p, machineId, nodeId, revision, data);
        return response;
      },
    );
  }
}
